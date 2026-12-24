// What a project's pages show, built from its state: the List, Board, Plan, Done and an item. The
// loaders under /p/[repo] add what only the database knows; the demo (PM74) uses these alone. So
// nothing here may reach the database, which src/lib/server/demo/demo.test.ts checks.
import type { Acceptance, Verdict } from '#lib/core/accept.ts';
import { diffLines } from '#lib/core/diff.ts';
import { driftAsk, driftText, type Drift } from '#lib/core/drift.ts';
import type { Evidence } from '#lib/core/evidence.ts';
import { isChangeKind } from '#lib/core/meta.ts';
import { isStarterPreamble } from '#lib/core/scaffold.ts';
import type { DoneView, ItemView, PlanTaskView, ProjectState } from '#lib/core/state.ts';
import { assigneesInUse, epicsInUse, row, sourceText, typesInUse } from './item-view.ts';
import type { ItemLinks, Resolved } from './cross.ts';
import type { FailedEdit } from './ops-view.ts';
import { inline, md } from './views.ts';

type Drifts = Record<string, Drift[]>;

export function listView(s: ProjectState, drift: Drifts) {
	// Items and notes in file order, under their sections: order is priority (§5.1).
	type Entry =
		| { kind: 'item'; start: number; item: ReturnType<typeof row> }
		| { kind: 'note'; start: number; title: string; html: string };
	const entries = (section: number | null): Entry[] =>
		[
			...s.items
				.filter((i) => i.section === section)
				.map((i) => ({
					kind: 'item' as const,
					start: i.start,
					item: row(s, i, true, drift[i.id])
				})),
			...s.notes
				.filter((n) => n.section === section)
				.map((n) => ({
					kind: 'note' as const,
					start: n.start,
					title: n.titleText,
					html: md(s, n.body)
				}))
		].sort((a, b) => a.start - b.start);
	const h = s.health;
	return {
		// Not the text a new backlog starts with, until there is a list for it to be above (PM79).
		preambleHtml:
			s.preambleText.trim() && (s.items.length || !isStarterPreamble(s.preambleText))
				? md(s, s.preambleText)
				: null,
		top: entries(null),
		sections: s.sections.map((sec) => ({
			title: sec.titleText,
			introHtml: sec.intro ? md(s, sec.intro) : null,
			entries: entries(sec.index)
		})),
		assignees: assigneesInUse(s),
		epics: epicsInUse(s),
		types: typesInUse(s),
		doneCount: s.items.filter((i) => i.status === 'done').length,
		jobs: [...new Set(s.items.map((i) => i.job).filter((j): j is string => !!j))].sort(),
		health: {
			warnings: h.warnings.map((w) => ({ line: w.line, message: w.message })),
			disagreements: h.disagreements,
			dangling: h.dangling.map((d) => `${d.ref} (from ${d.where})`),
			unknownTasks: h.unknownTasks,
			configWarnings: h.configWarnings,
			assignees: h.assignees,
			changes: h.changes,
			epics: h.epics,
			notes: h.notes
		}
	};
}

const COLUMNS = ['todo', 'in progress', 'blocked', 'in review', 'built', 'done'] as const;

export function boardView(s: ProjectState, drift: Drifts) {
	const rows = s.items.map((i) => row(s, i, false, drift[i.id]));
	const lane = (section: number | null, title: string) => ({
		title,
		section,
		cells: COLUMNS.map((c) => rows.filter((r) => r.section === section && r.status === c))
	});
	const lanes = [
		...(rows.some((r) => r.section === null) ? [lane(null, 'Before the first section')] : []),
		...s.sections.map((sec) => lane(sec.index, sec.titleText))
	].filter((l) => l.cells.some((c) => c.length));
	// Shipped in the last 30 days (§9): removed from the backlog, so they have no section.
	const recent = s.done.filter(
		(d) => !d.unpruned && d.at && Date.now() - Date.parse(d.at) < 30 * 86_400_000
	);
	return {
		columns: COLUMNS,
		assignees: assigneesInUse(s),
		epics: epicsInUse(s),
		types: typesInUse(s),
		lanes,
		shipped: recent.map((d) => ({ id: d.id, title: d.title, at: d.at }))
	};
}

export function planView(s: ProjectState, plan: NonNullable<ProjectState['plan']>) {
	const task = (t: PlanTaskView) => ({
		number: t.number,
		titleHtml: inline(s, t.title),
		status: t.status,
		noteHtml: t.note ? inline(s, t.note) : null,
		note: t.note,
		statusRaw: t.statusRaw,
		items: t.items,
		line: t.line
	});
	const current = plan.tasks.filter((t) => !t.superseded);
	return {
		next: plan.next,
		groups: plan.groups.map((g) => ({
			...g,
			tasks: current.filter((t) => t.group === g.title).map(task)
		})),
		history: plan.tasks.filter((t) => t.superseded).map(task),
		disagreements: s.health.disagreements,
		unknown: s.health.unknownTasks
	};
}

/** Where the project is on GitHub; the demo has no repository, so it has a page of its own. */
export const repoUrl = (s: ProjectState) => s.repoUrl ?? `https://github.com/${s.owner}/${s.repo}`;

export function doneView(s: ProjectState) {
	return {
		repoUrl: repoUrl(s),
		done: s.done.map((d) => ({
			id: d.id,
			titleHtml: inline(s, d.title),
			at: d.at,
			aboutAt: d.aboutAt ?? null,
			commit: d.commit,
			pr: d.pr,
			unpruned: d.unpruned
		})),
		deleted: s.deleted.map((d) => ({
			id: d.id,
			titleHtml: inline(s, d.title),
			at: d.at,
			by: d.by
		}))
	};
}

interface Gone {
	id: string;
	title: string;
	bodyHtml: string;
}

/** An item's page: the item, or what became of it. */
export interface ItemPage {
	/** Just added, and the sync hasn't caught up (PM17). */
	adding: boolean;
	deleted: (Gone & { at: string; by: string | null; commit: string }) | null;
	done: (Gone & { at: string | null; commit: string | null; pr: number | null }) | null;
	item: (ReturnType<typeof itemView> & ItemExtras) | null;
	repoUrl?: string;
	main?: string;
	accept?: ProjectState['accept'];
	/** Whether the project's accept setting covers a built item, and if not why (PM68). */
	verdict?: (Verdict & { auto: boolean }) | null;
	/** Who or which rule accepted an item that is done (PM68). */
	accepted?: Acceptance | null;
	/** For a bug: items it names that a rule accepted (PM68). */
	behind?: Acceptance[];
	/** The person's own edit of this item that didn't reach GitHub (PM54). */
	failed?: FailedEdit | null;
}

/** What an item's page shows from beyond its own project: the team's people and projects. */
export interface ItemExtras {
	commentFor: string;
	forChoices: string[];
	logins: string[];
	epicHref: string | null;
	waits: Resolved[];
	elsewhere: ItemLinks;
}

/** An item's last text, without its heading: the page has its own. */
const bodyHtml = (s: ProjectState, body: string) => md(s, body.replace(/^###[^\n]*\n/, ''));

export function doneItemView(s: ProjectState, done: DoneView): ItemPage {
	return {
		adding: false,
		deleted: null,
		done: {
			id: done.id,
			title: done.title,
			at: done.at,
			commit: done.commit,
			pr: done.pr,
			bodyHtml: bodyHtml(s, done.body)
		},
		item: null,
		repoUrl: repoUrl(s)
	};
}

export function deletedItemView(s: ProjectState, gone: ProjectState['deleted'][number]): ItemPage {
	return {
		adding: false,
		deleted: {
			id: gone.id,
			title: gone.title,
			at: gone.at,
			by: gone.by,
			commit: gone.commit,
			bodyHtml: bodyHtml(s, gone.body)
		},
		done: null,
		item: null,
		repoUrl: repoUrl(s)
	};
}

/** The parts of an item's page that come from its own project's state. */
export function itemView(
	s: ProjectState,
	it: ItemView,
	{ drift, evidence }: { drift: Drift[]; evidence: Evidence | null }
) {
	const linked = new Set(it.branches.map((b) => b.name));
	const deploy = new Set(s.branches.filter((b) => b.isDeploy).map((b) => b.name));
	return {
		id: it.id,
		star: it.star,
		titleHtml: inline(s, it.title),
		titleText: it.titleText,
		job: it.job,
		size: it.size,
		assignee: it.assignee,
		evidence,
		// What git says against the item's status (PM40), with a comment to ask the agent.
		drift: drift.map((d) => ({ html: inline(s, driftText(d)), ask: driftAsk(it.id, d) })),
		epic: it.epic,
		type: it.type,
		inferred: it.inferred,
		found: it.found,
		raised: it.raised,
		change: it.change,
		changeRaw: it.changeRaw,
		changeAssumed: !isChangeKind(it.changeRaw),
		comment: it.comment,
		reply: it.reply,
		section: it.section === null ? null : (s.sections[it.section]?.titleText ?? null),
		status: it.status,
		rule: it.statusSource.rule,
		source: sourceText(it),
		sourceDetail: it.statusSource.detail,
		blocked: it.blocked,
		waitingHtml: it.waiting ? inline(s, it.waiting) : null,
		meta: (it.meta ?? []).map((e) => ({ key: e.key, html: inline(s, e.value) })),
		noMeta: !it.meta,
		bodyHtml: md(s, it.body),
		branches: it.branches,
		inferredBranches: it.inferredBranches,
		prs: it.prs,
		tasks: it.tasks.map((t) => ({ ...t, titleHtml: inline(s, t.title) })),
		disagreements: it.disagreements,
		hints: it.hints,
		pending: it.pending,
		line: it.line,
		// Diffs for the branches doing this item's work. Other branches' copies are usually just
		// older (a branch behind main carries main's old backlog), so they are only named.
		diffs: it.differs
			.filter((d) => linked.has(d.branch))
			.map((d) => ({ branch: d.branch, lines: diffLines(it.source, d.source) })),
		editable: !!it.task,
		olderCopies: it.differs
			.filter((d) => !linked.has(d.branch) && !deploy.has(d.branch))
			.map((d) => d.branch)
	};
}
