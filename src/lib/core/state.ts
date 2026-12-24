// A project's state for the views (spec §9), assembled from the cached parses of every active
// branch: each item's derived status and where it came from, its links, the plan, the branches,
// what is done, and the health panel. Pure: the server loader passes the rows in.
import type { TaskSetup } from './task-add.ts';
import type { TaskInfo } from './task-edit.ts';
import { isHere, refString } from './crossref.ts';
import {
	parseBacklog,
	type Backlog,
	type Item,
	type Note,
	type Section,
	type Warning
} from './backlog.ts';
import { assigneeProblem } from './assignee.ts';
import { EDIT_BRANCH, parsePrText } from './branchref.ts';
import { declaredEpic, epicId, rollUp, type EpicDeclaration, type EpicRollup } from './epics.ts';
import type { AcceptApproval, AcceptPolicy, Config } from './config.ts';
import { mergeBugs } from './bugs.ts';
import { link, type Dangling, type Edge } from './link.ts';
import {
	isChangeKind,
	normaliseChange,
	type ChangeKind,
	type MetaEntry,
	type Status
} from './meta.ts';
import type { Group, Task } from './progress.ts';
import { deriveStatus, type LinkedBranch, type LinkedPr, type StatusSource } from './status.ts';
import { say } from '#lib/text.ts';

export interface PrInfo {
	number: number;
	title: string;
	body: string | null;
	state: 'OPEN' | 'MERGED' | 'CLOSED';
	isDraft: boolean;
	url: string;
	baseRefName: string;
	headRefName: string;
	createdAt: string;
	mergedAt: string | null;
}

/** A backlog parse as the sync caches it: each item carries its source, and the preamble its text. */
export interface StoredBacklog extends Omit<Backlog, 'items'> {
	items: (Item & { source: string })[];
	preambleText?: string;
	/** Read from a Backlog.md folder (PM42): read-only. */
	taskFolder?: boolean;
	/** The team's own statuses, in order, for a task folder. */
	taskStatuses?: string[];
	/** Where a new task goes (PM42 §6.3). */
	taskSetup?: TaskSetup;
}

export interface StoredPlan {
	tasks: Task[];
	groups: Group[];
	next: string | null;
	unknown: string[];
}

export interface RefInput {
	name: string;
	headOid: string;
	committedAt: string;
	ahead: number;
	behind: number;
	active: boolean;
	message: string;
	prs: PrInfo[];
	backlog: StoredBacklog | null;
	/** The bugs file's parse (PM29), merged into `backlog` when the state is assembled. */
	bugs?: StoredBacklog | null;
	plan: StoredPlan | null;
	/** The epics `epics.md` declares (PM28), read for main only. */
	epics?: EpicDeclaration[] | null;
}

export interface DoneInput {
	itemId: string;
	title: string;
	lastBody: string;
	removedOid: string;
	removedAt: string;
	prNumber: number | null;
	/** Set when Project Magic's own Remove deleted it (PM24): not shipped, only gone. */
	deleted?: { by: string | null; at: string } | null;
}

/** A model's proposed status for an item with no meta line (PM3). */
export interface InferenceInput {
	itemId: string;
	/** The item's text when the model read it; the proposal is dropped if the item has changed. */
	source: string;
	status: Status;
	waiting: string | null;
	model: string;
}

export interface StateInput {
	/** A task folder was found beside a `backlog.md` that has items. */
	taskFolderIgnored?: boolean;
	owner: string;
	repo: string;
	config: Config;
	configWarnings: string[];
	refs: RefInput[];
	done: DoneInput[];
	inferences?: InferenceInput[];
	/** When each Backlog.md task was finished (PM42). */
	finished?: {
		id: string;
		finishedAt: string | null;
		approximate: boolean;
		commitOid: string | null;
		prNumber: number | null;
	}[];
	lastSyncAt: string | null;
	lastError: string | null;
	now: number;
}

export interface BranchLink {
	name: string;
	ahead: number;
	behind: number;
	active: boolean;
	committedAt: string;
	message: string;
}

export interface PrLink {
	number: number;
	title: string;
	state: PrInfo['state'];
	draft: boolean;
	url: string;
	branch: string;
}

export interface TaskLink {
	number: string;
	title: string;
	status: Task['status'];
	group: string | null;
}

export interface ItemView {
	id: string;
	idKind: Item['idKind'];
	title: string;
	titleText: string;
	star: boolean;
	job: string | null;
	/** The heading's own ` — WORD` tag, which an edit rewrites when the meta line has no Job. */
	headingJob: string | null;
	size: string | null;
	/** Who it is for (PM16), as written; null is anyone's. */
	assignee: string | null;
	/** Its epic's id (PM1), or null. */
	epic: string | null;
	/** `Type:` lower-cased, such as `bug` or `feature` (PM2); null when not given. */
	type: string | null;
	/** Where a bug was found and when it was raised, as written (PM2). */
	found: string | null;
	raised: string | null;
	/** The item's kind of change (PM72): `customer`, `reviewed` or `routine`. A missing or
	 * unknown `Change:` counts as `customer`, so a mistake never skips a person's check. */
	change: ChangeKind;
	/** What `Change:` says, as written; null when the item has no `Change:` key. An unknown
	 * value is kept here and listed in the health panel. */
	changeRaw: string | null;
	/** `Comment:` and `Reply:` (PM32): a comment for the agents, and their reply for a person. */
	comment: string | null;
	reply: string | null;
	section: number | null;
	/** The file it lives in when that is `bugs.md`, else null (PM29). */
	file: string | null;
	line: number;
	start: number;
	meta: MetaEntry[] | null;
	body: string;
	source: string;
	status: Status;
	statusSource: StatusSource;
	blocked: boolean;
	waiting: string | null;
	branches: BranchLink[];
	prs: PrLink[];
	tasks: TaskLink[];
	disagreements: string[];
	hints: string[];
	/** Other branches' copies that differ from main's, for the item view's diffs. */
	differs: { branch: string; source: string }[];
	task: TaskInfo | null;
	/** A model's guess for an item with no meta line (PM3): shown as inferred, never used for status. */
	inferred: { status: Status; waiting: string | null; model: string } | null;
	/** Changed in the open Project Magic edits PR (§10.3). */
	pending: boolean;
	/** Older branches probably about this item (§6, source 6): shown, never used for status. */
	inferredBranches: string[];
}

export interface BranchView extends BranchLink {
	isMain: boolean;
	/** An item this older branch is probably about (§6, source 6). */
	inferred: string | null;
	prs: PrLink[];
	items: string[];
	tasks: string[];
	/** Active work the backlog doesn't know about (§9: listed first). */
	unlinked: boolean;
	isEdits: boolean;
	/** A deployment branch: main is merged into it by PR (both projects' `vercel`). Not work. */
	isDeploy: boolean;
}

export interface DoneView {
	id: string;
	title: string;
	at: string | null;
	commit: string | null;
	pr: number | null;
	body: string;
	/** Its epic's id (PM1), read from the item as it was removed. */
	epic: string | null;
	/** Still on main with `done` in its meta line, waiting to be pruned. */
	unpruned: boolean;
	/** A date from a task file's `updated_date` (PM42): shown, and counted in no figure. */
	aboutAt?: string;
}

/** An item deleted with Project Magic's Remove (PM24): gone from the backlog, never shipped. */
export interface DeletedView {
	id: string;
	title: string;
	at: string;
	commit: string;
	/** The GitHub login of whoever deleted it, if known. */
	by: string | null;
	body: string;
}

export interface Health {
	lastError: string | null;
	warnings: Warning[];
	dangling: Dangling[];
	disagreements: string[];
	unknownTasks: string[];
	configWarnings: string[];
	notes: string[];
	/** Items whose `For:` doesn't start with person or agent (PM16). */
	assignees: string[];
	/** Items whose `Change:` isn't one of the known kinds; each counts as `customer` (PM72). */
	changes: string[];
	/** Items whose `Epic:` isn't an epic id (PM1). */
	epics: string[];
}

export interface PlanTaskView extends Task {
	items: string[];
}

export interface ProjectState {
	owner: string;
	repo: string;
	/** Set for the demo only (PM74): where its pages are, instead of `/p/{repo}`, and what stands
	 * in for its repository on GitHub. */
	base?: string;
	repoUrl?: string;
	name: string;
	main: string;
	lastSyncAt: string | null;
	hasBacklog: boolean;
	/** Items come from a Backlog.md folder (PM42): they can't be edited here. */
	readOnly: boolean;
	taskStatuses: string[];
	taskSetup: TaskSetup | null;
	/** There is a Backlog.md folder, and `backlog.md` has items, so it is used instead (PM42). */
	taskFolderIgnored: boolean;
	/** False when the project opted out of models with `inference: false` (PM3, PM4). */
	inferenceAllowed: boolean;
	/** Whether the project allows batch edits (PM25). */
	batchEdits: boolean;
	/** Hours of quiet before an in-progress item is stalled (PM40). */
	stallHours: number;
	/** The `accept` policy (PM72/PM68): which built items may be accepted without a person's check. */
	accept: AcceptPolicy;
	acceptApproval: AcceptApproval;
	acceptAuto: boolean;
	preambleText: string;
	sections: Section[];
	items: ItemView[];
	notes: Note[];
	plan: { tasks: PlanTaskView[]; groups: Group[]; next: string | null } | null;
	branches: BranchView[];
	done: DoneView[];
	deleted: DeletedView[];
	/** Each epic and what is in it (PM1). */
	epics: EpicRollup[];
	/** This project's PRs whose `Backlog:` line names another repository's items (PM36). */
	crossPrs: { pr: PrLink; refs: string[] }[];
	health: Health;
	/** The last commit on any branch. */
	lastCommit: { branch: string; at: string; message: string } | null;
	/** Every id in use or used before: main, every active branch, and done history (§10.1). */
	usedIds: string[];
	newIdPrefix: string | null;
	/** The bugs file when main has one (PM29), and the prefix for a new bug. */
	bugsFile: string | null;
	/** The plan's file when main has one (PM6). */
	progressPath: string | null;
	bugPrefix: string;
	/** The file a new epic is declared in (PM1): the `epics` key; null when none is read. */
	epicsPath: string | null;
}

const prLink = (p: PrInfo): PrLink => ({
	number: p.number,
	title: p.title,
	state: p.state,
	draft: p.isDraft,
	url: p.url,
	branch: p.headRefName
});

/**
 * A meta key's value, read from the entries, which every cached parse has: a parse cached before
 * the key was known (PM32's `Comment:` and `Reply:`) lacks its field, and the parser version is
 * kept so caches stay valid (PM28).
 */
function metaValue(meta: { entries: MetaEntry[] } | null, key: string): string | null {
	return meta?.entries.find((e) => e.key.toLowerCase() === key)?.value.trim() || null;
}

export function assembleState(raw: StateInput): ProjectState {
	const { config } = raw;
	// The bugs file reads as part of the backlog from here on (PM29).
	const input: StateInput = {
		...raw,
		refs: raw.refs.map((r) =>
			r.bugs && config.bugs ? { ...r, backlog: mergeBugs(r.backlog, r.bugs, config.bugs) } : r
		)
	};
	const main = input.refs.find((r) => r.name === config.main) ?? null;
	const items = main?.backlog?.items ?? [];
	const plan = main?.plan ?? null;
	const active = input.refs.filter((r) => r.active);
	const refByName = new Map(input.refs.map((r) => [r.name, r]));

	// Every PR once, from the branch it was opened from.
	const prs = new Map<number, PrInfo>();
	for (const r of input.refs)
		for (const p of r.prs) if (p.headRefName === r.name) prs.set(p.number, p);

	// Tasks that exist: main's, and active branches' where main lacks them (a branch adds rows).
	const tasks = new Map<string, Task>();
	for (const r of [...active.filter((r) => r !== main), ...(main ? [main] : [])])
		for (const t of r.plan?.tasks ?? []) if (!t.superseded) tasks.set(t.number, t);

	const copies = active
		.filter((r) => r.backlog)
		.map((r) => ({ branch: r.name, items: r.backlog!.items as Item[] }));
	const links = link({
		items: items as Item[],
		tasks: tasks.keys(),
		branches: input.refs.map((r) => ({ name: r.name })),
		prs: [...prs.values()].map((p) => ({
			number: p.number,
			title: p.title,
			body: p.body,
			headRef: p.headRefName
		})),
		copies,
		here: input,
		taskFolder: !!main?.backlog?.taskFolder
	});
	// Inferred links (source 6) are shown, labelled, but never feed status (§6).
	const edgesOf = (id: string) =>
		links.edges.filter((e) => e.from.kind === 'item' && e.from.id === id && e.source !== 6);
	const inferredOf = (id: string) =>
		links.edges.flatMap((e) =>
			e.source === 6 && e.from.kind === 'item' && e.from.id === id && e.to.kind === 'branch'
				? [e.to.name]
				: []
		);
	const branchLink = (r: RefInput): BranchLink => ({
		name: r.name,
		ahead: r.ahead,
		behind: r.behind,
		active: r.active,
		committedAt: r.committedAt,
		message: r.message
	});

	const edits = refByName.get(EDIT_BRANCH);
	const inferences = new Map((input.inferences ?? []).map((i) => [i.itemId, i]));
	const views: ItemView[] = items.map((it) => {
		const edges = edgesOf(it.id);
		const pick = <K extends Edge['to']['kind']>(kind: K) =>
			edges.map((e) => e.to).filter((t): t is Extract<Edge['to'], { kind: K }> => t.kind === kind);
		const branches = pick('branch')
			.map((b) => refByName.get(b.name))
			.filter((r): r is RefInput => !!r && r !== main);
		const itemPrs = pick('pr')
			.map((p) => prs.get(p.number))
			.filter((p): p is PrInfo => !!p);
		const itemTasks = pick('task')
			.map((t) => tasks.get(t.number))
			.filter((t): t is Task => !!t);
		const otherCopies = active
			.filter((r) => r !== main && r.name !== EDIT_BRANCH && r.backlog)
			.flatMap((r) => {
				const c = r.backlog!.items.find((x) => x.id === it.id);
				return c ? [{ branch: r.name, item: c as Item, text: c.source }] : [];
			});
		const d = deriveStatus({
			item: it,
			text: it.source,
			removed: false,
			branches: branches.map((r): LinkedBranch => ({
				name: r.name,
				active: r.active,
				ahead: r.ahead,
				committedAt: r.committedAt
			})),
			prs: itemPrs.map((p): LinkedPr => ({
				number: p.number,
				state: p.state === 'OPEN' ? 'open' : p.state === 'MERGED' ? 'merged' : 'closed',
				draft: p.isDraft
			})),
			copies: otherCopies,
			tasks: itemTasks
		});
		const guess = it.meta ? undefined : inferences.get(it.id);
		const editCopy = edits?.active ? edits.backlog?.items.find((x) => x.id === it.id) : undefined;
		return {
			id: it.id,
			idKind: it.idKind,
			title: it.title,
			titleText: it.titleText,
			star: it.star,
			job: it.job,
			headingJob: it.headingJob,
			size: it.meta?.size ?? null,
			assignee: it.meta?.for || null,
			epic: epicId(it.meta?.epic, input),
			type: it.meta?.type?.trim().toLowerCase() || (it.file ? 'bug' : null),
			found: it.meta?.found || null,
			raised: it.meta?.raised || null,
			change: normaliseChange(it.meta?.change),
			changeRaw: it.meta?.change ?? null,
			comment: metaValue(it.meta, 'comment'),
			reply: metaValue(it.meta, 'reply'),
			section: it.section,
			file: it.file ?? null,
			line: it.line,
			start: it.start,
			meta: it.meta?.entries ?? null,
			body: it.body,
			source: it.source,
			status: d.status,
			statusSource: d.source,
			blocked: d.blocked,
			waiting: d.waiting,
			branches: branches.map(branchLink),
			prs: itemPrs.map(prLink),
			tasks: itemTasks.map((t) => ({
				number: t.number,
				title: t.title,
				status: t.status,
				group: t.group
			})),
			disagreements: d.disagreements,
			hints: d.hints,
			differs: d.differs.map((c) => ({ branch: c.branch, source: c.text })),
			inferred:
				guess && guess.source === it.source
					? { status: guess.status, waiting: guess.waiting, model: guess.model }
					: null,
			// A task folder's edits branch holds only the tasks it changed.
			pending:
				!!edits?.active &&
				(main?.backlog?.taskFolder
					? !!editCopy && editCopy.source !== it.source
					: (editCopy?.source ?? null) !== it.source),
			// A further edit starts from the file as the edits branch has it.
			task: (edits?.active ? editCopy?.task : undefined) ?? it.task ?? null,
			inferredBranches: inferredOf(it.id)
		};
	});

	const deploy = new Set(
		(main?.prs ?? []).filter((p) => p.headRefName === main?.name).map((p) => p.baseRefName)
	);
	const branchViews: BranchView[] = input.refs
		.map((r) => {
			const es = links.edges.filter(
				(e) =>
					(e.to.kind === 'branch' && e.to.name === r.name) ||
					(e.to.kind === 'pr' && prs.get(e.to.number)?.headRefName === r.name)
			);
			const confident = es.filter((e) => e.source !== 6);
			const inferred = es.find((e) => e.source === 6 && e.from.kind === 'item');
			const itemIds = [
				...new Set(confident.flatMap((e) => (e.from.kind === 'item' ? [e.from.id] : [])))
			];
			const taskIds = [
				...new Set(es.flatMap((e) => (e.from.kind === 'task' ? [e.from.number] : [])))
			];
			const isMain = r === main;
			const isEdits = r.name === EDIT_BRANCH;
			const isDeploy = deploy.has(r.name);
			return {
				...branchLink(r),
				isMain,
				isEdits,
				isDeploy,
				prs: r.prs.filter((p) => p.headRefName === r.name).map(prLink),
				items: itemIds,
				tasks: taskIds,
				inferred: inferred && inferred.from.kind === 'item' ? inferred.from.id : null,
				unlinked: r.active && !isMain && !isEdits && !isDeploy && !itemIds.length && !taskIds.length
			};
		})
		.sort(
			(a, b) =>
				Number(b.isMain) - Number(a.isMain) ||
				Number(b.unlinked) - Number(a.unlinked) ||
				Number(b.active) - Number(a.active) ||
				b.committedAt.localeCompare(a.committedAt)
		);

	// A finished task stays in its folder, so it is done and has a date (PM42).
	const readOnly = !!main?.backlog?.taskFolder;
	const finished = new Map((input.finished ?? []).map((f) => [f.id, f]));
	const tasksDone: DoneView[] = !readOnly
		? []
		: views
				.filter((v) => v.status === 'done')
				.map((v) => {
					const f = finished.get(v.id);
					return {
						id: v.id,
						title: v.title,
						at: f && !f.approximate ? f.finishedAt : null,
						...(f?.approximate && f.finishedAt ? { aboutAt: f.finishedAt } : {}),
						commit: f?.commitOid ?? null,
						pr: f?.prNumber ?? null,
						body: v.body,
						epic: v.epic,
						unpruned: false
					};
				})
				.sort((a, b) => (b.at ?? b.aboutAt ?? '').localeCompare(a.at ?? a.aboutAt ?? ''));

	const done: DoneView[] = [
		...tasksDone,
		...views
			.filter((v) => !readOnly && v.meta && v.status === 'done' && v.statusSource.rule === 1)
			.map((v) => ({
				id: v.id,
				title: v.title,
				at: null,
				commit: null,
				pr: null,
				body: v.body,
				epic: v.epic,
				unpruned: true
			})),
		...input.done
			.filter((d) => !d.deleted)
			.map((d) => ({
				id: d.itemId,
				title: d.title,
				at: d.removedAt,
				commit: d.removedOid,
				pr: d.prNumber,
				body: d.lastBody,
				epic: epicId(parseBacklog(d.lastBody).items[0]?.meta?.epic, input),
				unpruned: false
			}))
			.sort((a, b) => b.at.localeCompare(a.at))
	];
	// An item still in the list is counted there, not again as done.
	const listed = new Set(views.map((v) => v.id));

	const deleted: DeletedView[] = input.done
		.filter((d) => d.deleted)
		.map((d) => ({
			id: d.itemId,
			title: d.title,
			at: d.removedAt,
			commit: d.removedOid,
			by: d.deleted!.by,
			body: d.lastBody
		}))
		.sort((a, b) => b.at.localeCompare(a.at));

	const planTasks: PlanTaskView[] | null = plan
		? plan.tasks.map((t) => ({
				...t,
				items: links.edges
					.filter(
						(e) =>
							e.from.kind === 'item' &&
							e.to.kind === 'task' &&
							e.to.number === t.number &&
							!t.superseded
					)
					.map((e) => (e.from as { id: string }).id)
			}))
		: null;

	const latest = [...input.refs].sort((a, b) => b.committedAt.localeCompare(a.committedAt))[0];
	return {
		owner: input.owner,
		repo: input.repo,
		name: config.name,
		main: config.main,
		lastSyncAt: input.lastSyncAt,
		hasBacklog: !!main?.backlog,
		readOnly,
		taskStatuses: main?.backlog?.taskStatuses ?? [],
		taskSetup: main?.backlog?.taskSetup ?? null,
		taskFolderIgnored: !!input.taskFolderIgnored,
		inferenceAllowed: config.inference !== false,
		batchEdits: config.batchEdits === true,
		stallHours: config.stallHours ?? 24,
		accept: config.accept ?? 'none',
		acceptApproval: config.acceptApproval ?? 'review',
		acceptAuto: config.acceptAuto ?? false,
		preambleText: main?.backlog?.preambleText ?? '',
		sections: main?.backlog?.sections ?? [],
		items: views,
		notes: main?.backlog?.notes ?? [],
		plan: plan && planTasks ? { tasks: planTasks, groups: plan.groups, next: plan.next } : null,
		branches: branchViews,
		done,
		deleted,
		crossPrs: [...prs.values()].flatMap((p) => {
			if (p.headRefName === EDIT_BRANCH) return [];
			const refs = parsePrText(p.title, p.body)
				.refs.filter((r) => !isHere(r.repo, input))
				.map(refString);
			return refs.length ? [{ pr: prLink(p), refs }] : [];
		}),
		epics: rollUp(
			[
				...views.flatMap((v) => {
					const id = declaredEpic(v.id);
					return id ? [{ id, title: v.titleText }] : [];
				}),
				...(main?.backlog?.sections ?? []).flatMap((sec) => {
					const id = declaredEpic(sec.titleText.split(/\s+/)[0] ?? '');
					return id ? [{ id, title: sec.titleText.slice(id.length).trim() }] : [];
				}),
				...(main?.epics ?? [])
			],
			views.map((v) => ({ id: v.id, epic: v.epic, status: v.status })),
			done.filter((d) => !d.unpruned && !listed.has(d.id)).map((d) => ({ id: d.id, epic: d.epic }))
		),
		health: {
			lastError: input.lastError,
			warnings: main?.backlog?.warnings ?? [],
			dangling: links.dangling,
			disagreements: views.flatMap((v) => v.disagreements),
			unknownTasks: plan?.unknown ?? [],
			configWarnings: input.configWarnings,
			notes: (main?.backlog?.notes ?? []).map((n) => n.titleText),
			epics: views.flatMap((v) => {
				const raw = v.meta?.find((e) => e.key.toLowerCase() === 'epic')?.value;
				return raw && !v.epic ? [`${v.id}: Epic ${raw} isn't an epic id (EP and a number)`] : [];
			}),
			assignees: views.flatMap((v) => {
				const problem = v.assignee ? assigneeProblem(v.assignee) : null;
				return problem ? [`${v.id}: ${say(problem)}`] : [];
			}),
			changes: views.flatMap((v) => {
				if (v.changeRaw == null || isChangeKind(v.changeRaw)) return [];
				const shown = v.changeRaw.trim();
				return [
					`${v.id}: Change ${shown ? `“${shown}”` : '(empty)'} isn't customer, reviewed or routine; counted as customer`
				];
			})
		},
		lastCommit: latest
			? { branch: latest.name, at: latest.committedAt, message: latest.message }
			: null,
		newIdPrefix: config.newIdPrefix,
		progressPath: main?.plan && config.progress ? config.progress : null,
		bugsFile: main?.bugs && config.bugs ? config.bugs : null,
		bugPrefix: config.bugPrefix,
		epicsPath: config.epics,
		usedIds: [
			...new Set([
				...active.flatMap((r) => r.backlog?.items.map((i) => i.id) ?? []),
				...input.done.map((d) => d.itemId)
			])
		]
	};
}
