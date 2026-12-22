// Acceptance rules (PM68): which of a project's built items its `accept` setting covers, the record
// of what was accepted, and acceptance without anyone pressing a button. The rules themselves are in
// core/accept.ts; the write is edits.ts's.
import { createHash } from 'node:crypto';
import {
	verdict,
	type Acceptance,
	type BuiltItem,
	type MergedPr,
	type Verdict
} from '#lib/core/accept.ts';
import type { ItemView, ProjectState } from '#lib/core/state.ts';
import { listPending } from './batch.ts';
import { write } from './actor.ts';
import { db } from './db.ts';
import { loadEvents } from './delivery.ts';
import { edits } from './edits.ts';
import { failed } from './ops.ts';
import { loadProjectState } from './project-state.ts';
import { projectById } from './projects.ts';

/** The item as it was judged, so an acceptance applies only to what the person saw. */
export const fingerprint = (source: string) =>
	createHash('sha256').update(source).digest('hex').slice(0, 16);

/** The logins and `For:` names that make "Sam's check" a routine one. Not the names of people with no
 * GitHub account (PM70): they choose those, so one could be chosen to make a check look routine. */
async function peopleOf(projectId: string, s: ProjectState): Promise<string[]> {
	const members = await db()<{ login: string }[]>`
		select u.github_login as login from project p
		join tenant_membership m on m.tenant_id = p.tenant_id and m.deleted_at is null
		join account u on u.account_id = m.account_id and u.deleted_at is null
		where p.project_id = ${projectId} and p.deleted_at is null and u.github_login is not null`;
	const named = s.items.flatMap((i) => i.assignee?.match(/^person\.([a-z0-9_-]+)/i)?.[1] ?? []);
	return [...new Set([...members.map((m) => m.login), ...named])];
}

const asBuilt = (it: ItemView, unsaved: boolean): BuiltItem => ({
	id: it.id,
	status: it.status,
	statusRule: it.statusSource.rule,
	change: it.change,
	waiting: it.waiting,
	comment: it.comment,
	reply: it.reply,
	unsaved
});

/**
 * The verdict on each built item, by id. `s` should be the saved state (`pending: false`), so an
 * edit nobody has saved yet can't change an answer. Empty when the project accepts by hand.
 */
export async function verdicts(
	projectId: string,
	s: ProjectState,
	merged?: MergedPr[]
): Promise<Record<string, Verdict>> {
	const built = s.items.filter((i) => i.status === 'built');
	if (s.accept === 'none' || !built.length) return {};
	const [prs, people, pending] = await Promise.all([
		merged ?? loadEvents(projectId).then((e) => e.prs),
		peopleOf(projectId, s),
		listPending(projectId)
	]);
	const held = new Set(pending.map((p) => p.item));
	const rules = { policy: s.accept, approval: s.acceptApproval };
	return Object.fromEntries(
		built.map((i) => [i.id, verdict(asBuilt(i, i.pending || held.has(i.id)), rules, prs, people)])
	);
}

/** The latest acceptance of each item, newest first. */
export async function acceptances(projectId: string): Promise<Acceptance[]> {
	const rows = await db()<
		{ item_id: string; at: Date; login: string | null; rule: string | null }[]
	>`select * from (
			select distinct on (e.item_id) e.item_id, e.created_at as at, coalesce(u.github_login, u.name) as login, e.rule
			from edit_attempt e left join account u on u.account_id = e.account_id
			where e.project_id = ${projectId} and e.op = 'accept' and e.error is null
			order by e.item_id, e.created_at desc
		) a order by at desc`;
	return rows.map((r) => ({
		itemId: r.item_id,
		at: r.at.toISOString(),
		by: r.login,
		rule: r.rule
	}));
}

/** One automatic acceptance at a time: when this one claimed it; null when another runs. */
async function claim(projectId: string): Promise<string | null> {
	// As text: a Date would lose the microseconds that tell one claim from another.
	const rows = await write<{ at: string }[]>`
		update project p set accept_claimed_at = clock_timestamp() from tenant t
		where p.project_id = ${projectId} and p.deleted_at is null and t.tenant_id = p.tenant_id and t.status = 'active' and not p.over_limit
		and (p.accept_claimed_at is null or p.accept_claimed_at < now() - interval '3 minutes')
		returning p.accept_claimed_at::text as at`;
	return rows[0]?.at ?? null;
}

/**
 * Accepts, as the App, the built items the project's rules cover and whose evidence is in, when
 * `accept_auto` is on. Called after a sync. Returns how many were accepted; never throws.
 */
export async function acceptByRule(projectId: string): Promise<number> {
	let claimed: string | null = null;
	try {
		const s = await loadProjectState(projectId, { pending: false });
		if (!s.acceptAuto || s.accept === 'none' || s.health.lastError) return 0;
		// An edits pull request a person has to merge: accepting more would only pile up behind it.
		if (s.branches.some((b) => b.isEdits && b.prs.some((p) => p.state === 'OPEN'))) return 0;
		const found = await verdicts(projectId, s);
		const ready = s.items.filter((i) => found[i.id]?.rule && !found[i.id].autoWhy);
		if (!ready.length) return 0;
		claimed = await claim(projectId);
		if (!claimed) return 0;
		// Not again within a day of the last time, so an item someone sent back isn't taken straight
		// out of their hands; and not again within an hour of failing.
		const recent = new Set(
			(
				await db()<{ item_id: string }[]>`
					select item_id from edit_attempt where project_id = ${projectId} and op = 'accept'
					and created_at > now() - (case when error is null then interval '1 day' else interval '1 hour' end)`
			).map((r) => r.item_id)
		);
		const items = ready.filter((i) => !recent.has(i.id));
		const project = items.length ? await projectById(projectId) : null;
		if (!project) return 0;
		const out = await edits.accept(
			project,
			null,
			items.map((i) => ({ item: i, rule: found[i.id].rule }))
		);
		if (out.detail) await failed('automatic acceptance', { projectId }, out.detail);
		return out.saved;
	} catch (e) {
		await failed('automatic acceptance', { projectId }, e);
		return 0;
	} finally {
		if (claimed)
			await write`update project set accept_claimed_at = null
				where project_id = ${projectId} and accept_claimed_at::text = ${claimed}`.catch(() => {});
	}
}
