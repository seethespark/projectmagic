// An edit from the app (spec §10): resolve where the backlog is, make the edit as the user,
// record it, keep the PR's description current, remember what state the edits are in, and sync.
import { TASKS_PATH } from './task-sync.ts';
import { countEvent } from './events.ts';
import { EDIT_BRANCH } from '#lib/core/branchref.ts';
import { SpliceError, type Op } from '#lib/core/splice.ts';
import { parseConfig, type Config } from '#lib/core/config.ts';
import { describeAcceptance } from '#lib/core/accept.ts';
import { needsAccept, onBehalf, opNeedsAccept, steering, writtenName } from '#lib/core/by-email.ts';
import { applyBatch, describeBatch, due as batchDue, opItem, opName } from '#lib/core/batch.ts';
import { statusChange, type EditableItem } from '#lib/core/edit-form.ts';
import { batchPref, listPending, queue } from './batch.ts';
import { write } from './actor.ts';
import { db } from './db.ts';
import { syncUntil } from './sync-runner.ts';
import { userById, type SessionUser } from './users.ts';
import type { ProjectRow } from './projects.ts';
import { ReauthRequired, userClient } from './user-token.ts';
import { installationClient } from './github-app.ts';
import { failed } from './ops.ts';
import { wantsReview } from '#lib/core/approve.ts';
import { approveAndMerge, type MergeReply } from './approve.ts';
import { approverFor, checkerFor, mayNow, recordCommit } from './approve-edits.ts';
import {
	applyChange,
	backlogChange,
	prBody,
	Question,
	WriteError,
	type FileChange,
	type WriteResult,
	type WriteTarget
} from './write.ts';
import { m, say, sayCode } from '#lib/text.ts';

/** A config cached before a key existed lacks it: the defaults fill in (as the views do). */
function withDefaults(cached: Config | null, repo: string): Config {
	const base = parseConfig(null, { name: repo, defaultBranch: 'main' }).config;
	return cached ? { ...base, ...cached } : base;
}

/** `file` is the item's file when it isn't the main backlog (PM29: `bugs.md`). */
async function target(project: ProjectRow, file: string | null = null) {
	// One round trip: the config, and the files on its main branch.
	const [row] = await db()<{ config_json: Config | null; paths: string[] }[]>`
		select p.config_json, coalesce((
			select array_agg(f.path) from cache.branch_file f
			where f.project_id = p.project_id and f.branch_name = coalesce(p.config_json->>'main', 'main')
		), '{}') as paths
		from project p where p.project_id = ${project.id} and p.deleted_at is null`;
	const config = withDefaults(row?.config_json ?? null, project.repo);
	const files = (row?.paths ?? []).map((path) => ({ path }));
	// Items live in the backlog and bugs files only, whatever a held edit says (PM70).
	const items = [...config.backlog, config.bugs];
	const path = file
		? items.includes(file) && files.some((f) => f.path === file)
			? file
			: undefined
		: config.backlog.find((p) => files.some((f) => f.path === p));
	if (!path) throw new Error(sayCode('project.no_file', { file: file ?? 'backlog' }));
	return {
		owner: project.owner,
		repo: project.repo,
		main: config.main,
		path,
		autoMerge: config.autoMerge,
		batchEdits: config.batchEdits
	};
}

/** Whether this person's item edits are held for a batch (PM25): the project allows it and they chose it. */
export async function batching(user: SessionUser, project: ProjectRow): Promise<boolean> {
	const [t, mine] = await Promise.all([target(project).catch(() => null), batchPref(user.id)]);
	return !!t?.batchEdits && mine;
}

/** What an edit returns: a write's result, or `queued` when it is held for the next save (PM25). */
/** `lagging`: the edit is on GitHub, but the cache hadn't caught up when the wait ran out (PM50). */
export type EditResult = (WriteResult & { lagging?: boolean }) | { kind: 'queued'; count: number };

/** Waits for the cache to hold an edit's commit, and records it when it doesn't in time. */
async function caughtUp(project: ProjectRow, ref: string, oid: string): Promise<boolean> {
	if (await syncUntil(project.id, ref, oid)) return true;
	await failed(
		'edit catch-up',
		{ projectId: project.id, trigger: 'edit' },
		`The sync didn’t reach ${oid.slice(0, 7)} on ${ref} in 10 s`
	);
	return false;
}

/** Counts a change to an item (PM97): an acceptance as one, whatever else it changed. */
const count = (op: Op) =>
	op.op === 'edit' && op.accepted
		? countEvent('item.accepted', 'person')
		: countEvent(
				'item.changed',
				op.op === 'add' || op.op === 'edit' || op.op === 'comment' ? op.op : 'other'
			);

/** Tasks read from a Backlog.md folder are changed in the repository, not here (PM42). */
async function refuseTaskFolder(projectId: string): Promise<void> {
	const [row] = await db()`select 1 from cache.branch_file
		where project_id = ${projectId} and path = ${TASKS_PATH}`;
	if (row) throw new WriteError(sayCode('item.read_only'));
}

export async function edit(
	user: SessionUser,
	project: ProjectRow,
	op: Op,
	base: string | null,
	file: string | null = null,
	/** The item's source as it is now, for a refusal that comes before a batch is saved (PM70). */
	seen: string | null = base
): Promise<EditResult> {
	await refuseTaskFolder(project.id);
	const [t, batching] = await Promise.all([target(project, file), batchPref(user.id)]);
	const itemId = op.op === 'add' ? op.item.id : op.id;
	const mayAccept = !user.byEmail || (await mayNow(user.id, project, 'accept'));
	if (!mayAccept) {
		const why = opNeedsAccept(op, seen);
		if (why) throw new WriteError(say(why));
	}
	// Batch mode (PM25): the project allows it and this person chose it.
	if (t.batchEdits && batching) {
		const waiting = await queue(project.id, user.id, op, base, file);
		await count(op);
		return { kind: 'queued', count: waiting };
	}
	const change = backlogChange(op);
	const { apply } = change;
	if (!mayAccept)
		// Checked again on the file itself, which may not be what they saw.
		change.apply = (text) => {
			const next = apply(text);
			const why = needsAccept(text, next);
			if (why) throw new SpliceError(why);
			return next;
		};
	const result = await perform(user, project, t, (gh, t) => applyChange(gh, t, change, base), {
		op: opName(op),
		item: itemId
	});
	if (result.kind === 'merged' || result.kind === 'pending') await count(op);
	return result;
}

/**
 * A change to another file in the repository: a plan task's status, or a document (PM6). The
 * path is trusted only as far as the caller has checked it; GitHub refuses what it can't find.
 */
export async function editFile(
	user: SessionUser,
	project: ProjectRow,
	path: string,
	change: FileChange,
	base: string | null,
	log: { op: string; item: string }
): Promise<WriteResult> {
	// The App writes only the backlog and bugs for someone (PM70): the rest can steer agents.
	if (user.byEmail) throw new WriteError(sayCode('edit.file_needs_github'));
	const t = await targetAt(project, path);
	return perform(user, project, t, (gh, t) => applyChange(gh, t, change, base), log);
}

/**
 * A blob's text as this project's repository holds it, or null. Never from the cache, which every
 * team shares, as the id comes from a browser (PM42).
 */
export async function blobText(
	user: SessionUser,
	project: ProjectRow,
	oid: string
): Promise<string | null> {
	if (!/^[0-9a-f]{40}$/.test(oid)) return null;
	const gh = user.byEmail ? installationClient(project.installationId) : userClient(user.id);
	const res = await gh.send<{ content: string }>(
		'GET',
		`/repos/${project.owner}/${project.repo}/git/blobs/${oid}`
	);
	return res.status === 200 ? Buffer.from(res.body.content, 'base64').toString('utf8') : null;
}

/**
 * A task's file (PM42 §6): as `editFile`, but someone with no GitHub account may, as they may edit
 * backlog.md. The caller has checked the path. The App doesn't approve or merge these unreviewed
 * for them (spec §10.2a), since a task file is not one of the paths it may.
 */
export async function editFileAs(
	user: SessionUser,
	project: ProjectRow,
	path: string,
	change: FileChange,
	base: string | null,
	log: { op: 'add' | 'edit' | 'comment' | 'remove'; item: string }
): Promise<WriteResult & { lagging?: boolean }> {
	const t = await targetAt(project, path);
	const result = await perform(user, project, t, (gh, t) => applyChange(gh, t, change, base), log);
	if (result.kind === 'merged' || result.kind === 'pending')
		await countEvent('item.changed', log.op === 'remove' ? 'other' : log.op);
	return result;
}

async function targetAt(project: ProjectRow, path: string): Promise<WriteTarget> {
	const [row] = await db()<
		{ config_json: Config | null }[]
	>`select config_json from project where project_id = ${project.id}`;
	const config = withDefaults(row?.config_json ?? null, project.repo);
	return {
		owner: project.owner,
		repo: project.repo,
		main: config.main,
		path,
		autoMerge: config.autoMerge
	};
}

function logMessage(op: string, item: string): string {
	if (op === 'plan') return `Plan: set ${item}`;
	if (op === 'doc') return `Doc: edit ${item}`;
	if (op === 'batch') return `Backlog: batch (${item})`;
	return `Backlog: ${op} ${item}`;
}

/** An edit_attempt row: the operation, the item, and who made it when not the acting user. */
interface LogEntry {
	op: string;
	item: string;
	user?: string;
	/** The acceptance rule that covered the item (PM68). */
	rule?: string | null;
}

/** `user` is null when no person is acting (PM68's automatic acceptance): the App then writes. It also
 * writes for someone with no GitHub account (PM70), whose rights the caller has checked. */
async function perform(
	user: SessionUser | null,
	project: ProjectRow,
	t: WriteTarget,
	run: (gh: ReturnType<typeof userClient>, t: WriteTarget) => Promise<WriteResult>,
	/** What to record: one edit, or (for a batch) the edits it applied, read after the write. */
	log: LogEntry | (() => LogEntry[])
): Promise<WriteResult & { lagging?: boolean }> {
	if (user?.byEmail && steering(t.path))
		throw new WriteError(sayCode('edit.path_needs_github', { path: t.path }));
	const gh =
		user && !user.byEmail ? userClient(user.id) : installationClient(project.installationId);
	const entries = () => {
		const list = typeof log === 'function' ? log() : [log];
		return list.length ? list : [{ op: 'batch', item: '' }];
	};
	const failed = async (error: string) => {
		for (const l of entries())
			await db()`insert into edit_attempt (project_id, account_id, item_id, op, error)
				values (${project.id}, ${l.user ?? user?.id ?? null}, ${l.item}, ${l.op}, ${error})`;
	};
	// Whoever's access writes it, and each edit's author. The App's access is nobody's.
	const people = () => [
		...(user!.byEmail ? [] : [user!.id]),
		...entries().map((l) => l.user ?? user!.id)
	];
	let result: WriteResult;
	try {
		const names = new Map<string, string | null>();
		if (user?.byEmail)
			for (const r of await db()<{ id: string; name: string | null }[]>`
				select account_id as id, name from account where account_id in ${db()([...new Set(people())])}`)
				names.set(String(r.id), r.name);
		result = await run(gh, {
			...t,
			forSomeone: user?.byEmail
				? {
						note: () =>
							onBehalf(entries().map((l) => names.get(l.user ?? user.id) ?? user.name ?? '')),
						checks: checkerFor(project, people)
					}
				: undefined,
			// An acceptance no person made (PM68) is neither approved nor recorded, so it waits for a
			// person, and so does a pull request that holds one: there is nobody whose access to check.
			wrote: user ? (sha) => recordCommit(project.id, sha) : undefined,
			approver: user ? await approverFor(project, people) : null
		});
	} catch (e) {
		if (!(e instanceof Question)) await failed(String(e));
		throw e;
	}

	if (result.kind === 'merged' || result.kind === 'pending') {
		for (const l of entries()) {
			await db()`
				insert into edit_attempt (project_id, account_id, item_id, op, base_oid, commit_oid, pr_number, rule)
				values (${project.id}, ${l.user ?? user?.id ?? null}, ${l.item}, ${l.op}, ${result.baseOid}, ${result.commit}, ${result.pr}, ${l.rule ?? null})`;
		}
		if (result.kind === 'pending') {
			// The PR stays open: describe every edit it holds.
			const edits = await db()<
				{ op: string; item_id: string; login: string | null; name: string | null; at: Date }[]
			>`
				select e.op, e.item_id, u.github_login as login, u.name, e.created_at as at from edit_attempt e
				left join account u on u.account_id = e.account_id
				where e.project_id = ${project.id} and e.pr_number = ${result.pr} and e.error is null order by e.created_at`;
			await gh.send('PATCH', `/repos/${project.owner}/${project.repo}/pulls/${result.pr}`, {
				body: prBody(
					edits.map((e) => ({
						message: logMessage(e.op, e.item_id),
						by:
							e.login ??
							(e.name ? writtenName(e.name) : e.op === 'accept' ? 'the accept setting' : null),
						at: e.at.toISOString()
					}))
				)
			});
		}
	} else if (result.kind === 'blocked' || result.kind === 'refused') {
		await failed(result.detail);
	}

	const state =
		result.kind === 'merged'
			? { state: null, detail: null, pr: null }
			: result.kind === 'pending'
				? { state: 'pending', detail: result.reason, pr: result.pr }
				: result.kind === 'blocked'
					? { state: result.state, detail: result.detail, pr: result.pr ?? null }
					: null;
	if (state)
		await write`update project set edit_state = ${state.state}, edit_detail = ${state.detail}, edit_pr = ${state.pr}
			where project_id = ${project.id}`;
	// Wait until the cache holds the commit, so the page the action redirects to shows the edit.
	if (result.kind === 'merged' || result.kind === 'pending') {
		const ok = await caughtUp(
			project,
			result.kind === 'merged' ? t.main : EDIT_BRANCH,
			result.commit
		);
		if (!ok) return { ...result, lagging: true };
	}
	return result;
}

/** The *Merge* button for a maintainer (§10.3): merge the open edits PR as them. */
export async function mergeEdits(
	user: SessionUser,
	project: ProjectRow
): Promise<{ ok: boolean; detail: string }> {
	const [row] = await db()<
		{ edit_pr: number | null }[]
	>`select edit_pr from project where project_id = ${project.id}`;
	if (!row?.edit_pr) return { ok: false, detail: sayCode('edit.no_open_pr') };
	const gh = userClient(user.id);
	const repo = `/repos/${project.owner}/${project.repo}`;
	const number = row.edit_pr;
	const merge = (sha?: string) =>
		gh.send<MergeReply['body']>('PUT', `${repo}/pulls/${number}/merge`, {
			merge_method: 'squash',
			...(sha ? { sha } : {})
		});
	const res = await merge();
	let merged = res.status === 200 ? (res.body?.sha ?? null) : null;
	if (res.status !== 200) {
		let why = res.body?.message ?? `status ${res.status}`;
		const approver = wantsReview(why) ? await approverFor(project, () => [user.id]) : null;
		if (approver) {
			const r = await approveAndMerge(approver, repo, number, merge);
			if ('merged' in r) merged = r.merged;
			else why = sayCode('approve.failed', { github: why, why: r.why });
		}
		if (!merged) return { ok: false, detail: why };
	}
	await gh.send('DELETE', `${repo}/git/refs/heads/${EDIT_BRANCH}`);
	await write`update project set edit_state = null, edit_detail = null, edit_pr = null where project_id = ${project.id}`;
	if (merged) await caughtUp(project, (await target(project)).main, merged);
	return { ok: true, detail: m.edits_merged({ number: row.edit_pr }) };
}

export interface SaveResult {
	/** Edits written in the commit, and edits left pending because their item changed. */
	saved: number;
	conflicts: number;
	detail: string | null;
}

interface Held {
	id: string;
	file: string | null;
	op: Op;
	base: string | null;
	user: string;
}

/** The items an edit names, so one that follows an edit still held waits for it. */
const named = (op: Op): string[] => [
	opItem(op),
	...('to' in op
		? 'before' in op.to
			? [op.to.before]
			: 'after' in op.to
				? [op.to.after]
				: []
		: []),
	...(op.op === 'edit' && op.change.id ? [op.change.id] : [])
];

/**
 * A file's batch, in order, split by whose access writes it. `by`, with a GitHub account, writes it
 * all. Otherwise those with GitHub accounts have theirs written as the first of them, and only the
 * rest are written by the App (PM70): never an edit GitHub might have refused its author.
 */
function runsOf(
	batch: Held[],
	by: SessionUser | null,
	authors: Map<string, SessionUser | null>
): { user: SessionUser | null; edits: Held[] }[] {
	const byGithub = by && !by.byEmail ? by : null;
	const first = batch.map((e) => authors.get(e.user)).find((u) => u && !u.byEmail) ?? null;
	const runs: { user: SessionUser | null; edits: Held[] }[] = [];
	for (const e of batch) {
		const author = authors.get(e.user) ?? null;
		const user = byGithub ?? (author?.byEmail ? author : first);
		const last = runs.at(-1);
		if (last && (last.user === user || (last.user?.byEmail && user?.byEmail))) last.edits.push(e);
		else runs.push({ user, edits: [e] });
	}
	return runs;
}

/**
 * Saves the pending edits (PM25): each file's batch, in order, as one commit on the edits branch
 * and one PR, as a single edit would. Edits are claimed first so two saves never take the same
 * ones. An edit whose item changed on main is left pending, flagged, and the others are saved.
 * `by` is who pressed Save; otherwise the edits' first author acts, with their token (`runsOf`).
 */
export async function savePending(
	project: ProjectRow,
	by: SessionUser | null = null
): Promise<SaveResult> {
	const claimed = await write<
		{ id: string; user_id: string; file: string | null; op: Op; base: string | null }[]
	>`update pending_edit set claimed_at = now()
		where project_id = ${project.id} and deleted_at is null and conflict is null
		and (claimed_at is null or claimed_at < now() - interval '3 minutes')
		returning pending_edit_id as id, account_id as user_id, file, op, base`;
	const edits: Held[] = claimed.map((r) => ({
		id: String(r.id),
		file: r.file,
		op: r.op,
		base: r.base,
		user: String(r.user_id)
	}));
	edits.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
	const out: SaveResult = { saved: 0, conflicts: 0, detail: null };
	const release = (ids: string[]) =>
		ids.length
			? write`update pending_edit set claimed_at = null where pending_edit_id in ${db()(ids)}`
			: Promise.resolve();
	let reauth: ReauthRequired | null = null;

	const authors = new Map<string, SessionUser | null>();
	/** What those with no GitHub account may do now, not when they made the edit. */
	const may = new Map<string, { edit: boolean; accept: boolean }>();
	try {
		for (const id of new Set(edits.map((e) => e.user))) {
			const u = await userById(id);
			authors.set(id, u);
			if (u?.byEmail)
				may.set(id, {
					edit: await mayNow(id, project, 'edit'),
					accept: await mayNow(id, project, 'accept')
				});
		}
	} catch (e) {
		await release(edits.map((e) => e.id));
		throw e;
	}
	const refuse = (e: Held, before: string, after: string): string | null => {
		const m = may.get(e.user);
		if (!m) return null;
		if (!m.edit) return sayCode('edit.no_longer_editor');
		const why = m.accept ? null : needsAccept(before, after);
		return why && say(why);
	};

	for (const file of new Set(edits.map((e) => e.file))) {
		const stuck = new Set<string>();
		for (const run of runsOf(
			edits.filter((e) => e.file === file),
			by,
			authors
		)) {
			// One that follows an edit still held would only be flagged as a conflict.
			const follows = run.edits.filter((e) => {
				const on = named(e.op).some((i) => stuck.has(i));
				if (on) for (const i of named(e.op)) stuck.add(i);
				return on;
			});
			await release(follows.map((e) => e.id));
			const batch = run.edits.filter((e) => !follows.includes(e));
			if (!batch.length) continue;
			const ids = batch.map((e) => e.id);
			const hold = async () => {
				await release(ids);
				for (const e of batch) for (const i of named(e.op)) stuck.add(i);
			};
			try {
				if (!run.user) throw new Error('The person who made these edits is no longer a user.');
				const t = await target(project, file);
				let applied: string[] = [];
				let conflicts: { id: string; detail: string }[] = [];
				const result = await perform(
					run.user,
					project,
					t,
					(gh, t) =>
						applyChange(gh, t, {
							apply: (text) => {
								const r = applyBatch(text, batch, refuse);
								applied = r.applied;
								conflicts = r.conflicts;
								return r.text;
							},
							describe: (text) =>
								describeBatch(
									text,
									batch.filter((e) => applied.includes(e.id)).map((e) => e.op)
								)
						}),
					// Read after the write: each applied edit, as its author made it.
					// A failure before anything applied is recorded against every edit in the batch.
					() => {
						const done = batch.filter((e) => applied.includes(e.id));
						return (done.length ? done : batch).map((e) => ({
							op: opName(e.op),
							item: opItem(e.op),
							user: e.user
						}));
					}
				);
				if (result.kind === 'merged' || result.kind === 'pending' || result.kind === 'unchanged') {
					if (applied.length)
						await write`update pending_edit set deleted_at = now() where pending_edit_id in ${db()(applied)}`;
					for (const c of conflicts)
						await write`update pending_edit set conflict = ${c.detail}, claimed_at = null where pending_edit_id = ${c.id}`;
					out.saved += applied.length;
					out.conflicts += conflicts.length;
				} else {
					await hold();
					out.detail =
						result.kind === 'blocked' || result.kind === 'refused' ? result.detail : null;
				}
			} catch (e) {
				await hold();
				if (e instanceof ReauthRequired) {
					// Others' edits can still be saved, and this is only for its author to mend.
					reauth = e;
					out.detail =
						'Some edits are held until the person who made them signs in with GitHub again.';
					continue;
				}
				out.detail = e instanceof Error ? e.message : String(e);
				await failed('pending save', { projectId: project.id }, e);
			}
		}
	}
	if (reauth && !by?.byEmail) throw reauth;
	return out;
}

/**
 * Accepts built items (PM68): each file's as one commit, as the person, or as the App when `by` is
 * null. An item that changed since `item` was read is left alone and counted as a conflict.
 */
export async function accept(
	project: ProjectRow,
	by: SessionUser | null,
	picks: { item: EditableItem & { source: string; file: string | null }; rule: string | null }[]
): Promise<SaveResult & { lagging: boolean; pending: boolean }> {
	await refuseTaskFolder(project.id);
	if (by?.byEmail && !(await mayNow(by.id, project, 'accept')))
		throw new WriteError(sayCode('accept.ask_admin'));
	const out = {
		saved: 0,
		conflicts: 0,
		detail: null as string | null,
		lagging: false,
		pending: false
	};
	for (const file of new Set(picks.map((p) => p.item.file))) {
		const batch = picks
			.filter((p) => p.item.file === file)
			.map((p, n) => ({
				id: String(n),
				rule: p.rule,
				base: p.item.source,
				op: {
					op: 'edit' as const,
					id: p.item.id,
					change: statusChange(p.item, 'done'),
					accepted: true
				}
			}));
		let applied: string[] = [];
		let conflicts = 0;
		const done = () => batch.filter((b) => applied.includes(b.id));
		const t = await target(project, file);
		const result = await perform(
			by,
			project,
			t,
			(gh, t) =>
				applyChange(gh, t, {
					apply: (text) => {
						const r = applyBatch(text, batch);
						applied = r.applied;
						conflicts = r.conflicts.length;
						return r.text;
					},
					describe: () =>
						describeAcceptance(
							done().map((b) => b.op.id),
							!by
						)
				}),
			() =>
				(done().length ? done() : batch).map((b) => ({
					op: 'accept',
					item: b.op.id,
					rule: b.rule
				}))
		);
		if (result.kind === 'blocked' || result.kind === 'refused') {
			out.detail = result.detail;
			break;
		}
		out.conflicts += conflicts;
		if (result.kind === 'merged' || result.kind === 'pending') {
			out.saved += applied.length;
			for (let i = 0; i < applied.length; i++)
				await countEvent('item.accepted', by ? 'person' : 'rule');
			out.lagging ||= !!result.lagging;
			out.pending ||= result.kind === 'pending';
		}
	}
	return out;
}

/**
 * Saves the pending edits if a batch is due (a quiet minute since the last edit, or five since the
 * first). Called on page loads and webhooks, so a save needs no scheduler of its own. Never throws:
 * a page must still load if the save can't be made.
 */
export async function savePendingIfDue(project: ProjectRow): Promise<void> {
	try {
		const pending = (await listPending(project.id)).filter((p) => !p.conflict && !p.claimed);
		if (batchDue(pending, Date.now())) await savePending(project);
	} catch (e) {
		// An expired sign-in is shown as held edits (PM54), not as a failure on every page load.
		if (!(e instanceof ReauthRequired)) await failed('pending save', { projectId: project.id }, e);
	}
}

/**
 * Posts a person's comment on an item's open PRs too (PM32), so an agent working on the branch
 * sees it without waiting to merge main. As the person, like their edits. A PR that can't take
 * the comment is skipped: the comment is already in the backlog. So is everyone's with no GitHub
 * account (PM70), as the App writes only the backlog and bugs for them.
 */
export async function commentOnPrs(
	user: SessionUser,
	project: ProjectRow,
	prs: { number: number; state: string; branch: string }[],
	item: { id: string; url: string },
	text: string,
	/** A Backlog.md task has no `Comment:` flag to speak of (PM42). */
	task = false
): Promise<number> {
	const open = prs.filter((p) => p.state === 'OPEN' && p.branch !== EDIT_BRANCH);
	if (!open.length || user.byEmail) return 0;
	const gh = userClient(user.id);
	const body = `${text.trim()}\n\n— @${user.githubLogin} on [${item.id}](${item.url}) in Project Magic. ${task ? 'It is also in the task’s file.' : 'It is also in the backlog, with `Comment:` set.'}`;
	let posted = 0;
	for (const p of open) {
		try {
			const res = await gh.send(
				'POST',
				`/repos/${project.owner}/${project.repo}/issues/${p.number}/comments`,
				{ body }
			);
			if (res.status === 201) posted++;
			else
				await failed('pr comment', { projectId: project.id }, `GitHub said ${res.status}`, {
					pr: p.number
				});
		} catch (e) {
			if (e instanceof ReauthRequired) throw e;
			await failed('pr comment', { projectId: project.id }, e, { pr: p.number });
		}
	}
	return posted;
}

/** An item added in the last minute, which the cache may not hold yet (PM17). */
export async function justAdded(projectId: string, itemId: string): Promise<boolean> {
	const [r] = await db()<{ n: number }[]>`
		select count(*)::int as n from edit_attempt
		where project_id = ${projectId} and item_id = ${itemId} and op = 'add' and error is null
		and created_at > now() - interval '1 minute'`;
	return (r?.n ?? 0) > 0;
}

export const edits = {
	accept,
	batching,
	commentOnPrs,
	edit,
	editFile,
	mergeEdits,
	justAdded,
	savePending,
	savePendingIfDue
};
