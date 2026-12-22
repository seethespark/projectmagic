// Which built items a project's `accept` setting covers (PM68). One pure function decides, for the
// bulk page, the item page and automatic acceptance alike, and says why an item still waits. When
// anything is unknown the answer is to wait: a mistake must never skip a person's check.
import { m } from '#lib/text.ts';
import type { AcceptApproval, AcceptPolicy } from './config.ts';
import type { PrEvidence } from './evidence.ts';
import type { ChangeKind, Status } from './meta.ts';

export interface AcceptRules {
	policy: AcceptPolicy;
	/** What counts as a person approving a `reviewed` item's pull request. */
	approval: AcceptApproval;
}

export interface BuiltItem {
	id: string;
	status: Status;
	/** The rule that gave the status (§7.2): only 4, main's own meta line, can be accepted. */
	statusRule: number;
	change: ChangeKind;
	waiting: string | null;
	comment: string | null;
	reply: string | null;
	/** An edit of this item that hasn't reached main. */
	unsaved: boolean;
}

/** A merged pull request, as the delivery sync keeps it. */
export interface MergedPr {
	number: number;
	at: string;
	backlog: string[];
	evidence?: PrEvidence | null;
}

export interface Verdict {
	/** The rule that covers the item, as it is recorded, or null when a person must accept it. */
	rule: string | null;
	/** Why the item waits for a person; null when it is covered. */
	why: string | null;
	/** Why a covered item can't be accepted without anyone looking; null when it can. */
	autoWhy: string | null;
}

const plain = (s: string) =>
	s.replace(/[*`_]/g, '').replace(/’/g, "'").trim().replace(/\.$/, '').toLowerCase();

const ROUTINE =
	/^(?:(?:(?:a|an|the|your)\s+)?(?:(?:person|human|founder|owner)(?:'s)?\s+)?|@?([a-z0-9-]+)'s\s+)(?:(?:acceptance|manual|quick|final|routine)\s+)?(?:check|acceptance|review|look|approval|sign-off)$/;

/**
 * Whether a waiting reason is only the routine check every built item gets: nothing, "a check",
 * "a person's review", or "Sam's check" where Sam is one of the project's people. Anything else
 * ("the lawyer's read", "Sam's check on a phone") is something specific, and waits for it.
 */
export function routineCheck(waiting: string | null, people: string[] | 'anyone'): boolean {
	const text = plain(waiting ?? '');
	if (!text) return true;
	const match = text.match(ROUTINE);
	if (!match) return false;
	const name = match[1];
	return (
		!name ||
		people === 'anyone' ||
		people.some((p) => name.length > 1 && p.toLowerCase().startsWith(name))
	);
}

/** Who approved a merged pull request, or why it can't be said that anyone did. */
function approvalOf(pr: MergedPr, approval: AcceptApproval): { by: string } | { why: string } {
	const e = pr.evidence;
	if (!e || e.approvals === undefined)
		return { why: m.accept_why_reviews_unread({ number: pr.number }) };
	if (e.approvals.length) return { by: `approved by @${e.approvals[0]} in PR #${pr.number}` };
	if (approval === 'merge' && e.mergedBy)
		return { by: `PR #${pr.number} merged by @${e.mergedBy}` };
	return {
		why:
			approval === 'merge'
				? m.accept_why_not_approved_or_merged({ number: pr.number })
				: m.accept_why_not_approved({ number: pr.number })
	};
}

export function verdict(
	it: BuiltItem,
	rules: AcceptRules,
	merged: MergedPr[],
	people: string[]
): Verdict {
	const wait = (why: string): Verdict => ({ rule: null, why, autoWhy: null });
	if (rules.policy === 'none') return wait(m.accept_why_by_hand());
	if (it.status !== 'built' || it.statusRule !== 4) return wait(m.accept_why_not_built());
	if (it.unsaved) return wait(m.accept_why_unsaved());
	if (it.reply) return wait(m.accept_why_reply());
	if (it.comment) return wait(m.accept_why_comment());
	if (!routineCheck(it.waiting, people)) return wait(m.accept_why_specific());

	const id = it.id.toLowerCase();
	const prs = merged
		.filter((p) => p.backlog.some((b) => b.toLowerCase() === id))
		.sort((a, b) => b.at.localeCompare(a.at));

	let rule: string;
	if (rules.policy === 'all') rule = 'accept: all';
	else if (it.change === 'customer') return wait(m.accept_why_customer());
	else if (it.change === 'routine') rule = 'accept: internal (routine)';
	else {
		// Every pull request that built it: an approval of the last one says nothing of the others.
		if (!prs.length) return wait(m.accept_why_no_merged_pr());
		const found = prs.map((p) => approvalOf(p, rules.approval));
		const missing = found.find((f) => 'why' in f);
		if (missing && 'why' in missing) return wait(missing.why);
		rule = `accept: internal (${(found[0] as { by: string }).by})`;
	}

	const newest = prs[0];
	const autoWhy = !newest
		? m.accept_why_no_pr()
		: newest.evidence?.ci === 'success'
			? null
			: newest.evidence?.ci === 'failure'
				? m.accept_why_ci_failed({ number: newest.number })
				: newest.evidence?.ci === 'pending'
					? m.accept_why_ci_pending({ number: newest.number })
					: m.accept_why_ci_none({ number: newest.number });
	return { rule, why: null, autoWhy };
}

/** The commit message for an acceptance: the items, and the rule when no person pressed a button. */
export function describeAcceptance(ids: string[], automatic: boolean): string {
	const shown = ids.slice(0, 8).join(', ') + (ids.length > 8 ? ` and ${ids.length - 8} more` : '');
	return `Backlog: accept ${shown}${automatic ? ' (by the accept setting)' : ''}`;
}

/** An acceptance as `edit_attempt` records it. */
export interface Acceptance {
	itemId: string;
	at: string;
	/** Who pressed the button; null when the rule accepted it by itself. */
	by: string | null;
	rule: string | null;
}

/**
 * The items accepted by a rule that a production bug leads back to: those its fix names, and those
 * the named items (usually the bug's own entry) mention in their text. Only what was accepted before
 * `before`, when the fix merged: the fix's own acceptance, later, caused nothing.
 */
export function rulesBehind(
	cited: string[],
	textOf: (id: string) => string | null,
	accepted: Acceptance[],
	before: string
): Acceptance[] {
	const named = new Set(cited.map((c) => c.toLowerCase()));
	const texts = cited.map((c) => textOf(c) ?? '');
	return accepted.filter((a) => {
		if (!a.rule || a.at >= before) return false;
		if (named.has(a.itemId.toLowerCase())) return true;
		const id = a.itemId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
		const re = new RegExp(`(?<![\\w.:-])${id}(?![\\w-]|\\.\\d)`);
		return texts.some((t) => re.test(t));
	});
}
