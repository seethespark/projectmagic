// An edit from the app (spec §10): resolve where the backlog is, make the edit as the user,
// record it, keep the PR's description current, remember what state the edits are in, and sync.
import { EDIT_BRANCH } from '#lib/core/branchref.ts';
import type { Op } from '#lib/core/splice.ts';
import { parseConfig, type Config } from '#lib/core/config.ts';
import { describeAcceptance } from '#lib/core/accept.ts';
import { applyBatch, describeBatch, due as batchDue, opItem, opName } from '#lib/core/batch.ts';
import { statusChange, type EditableItem } from '#lib/core/edit-form.ts';
import { batchPref, listPending, queue } from './batch.ts';
import { db } from './db.ts';
import { syncUntil } from './sync-runner.ts';
import { userById, type SessionUser } from './users.ts';
import type { ProjectRow } from './projects.ts';
import { ReauthRequired, userClient } from './user-token.ts';
import { installationClient } from './github-app.ts';
import { failed, missingSchema } from './ops.ts';
import { wantsReview } from '#lib/core/approve.ts';
import { approveAndMerge, type MergeReply } from './approve.ts';
import { approverFor, recordCommit } from './approve-edits.ts';
import {
	applyChange,
	applyEdit,
	prBody,
	type FileChange,
	type WriteResult,
	type WriteTarget
} from './write.ts';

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
			select array_agg(f.path) from ref_file f
			where f.project_id = p.id and f.ref_name = coalesce(p.config_json->>'main', 'main')
		), '{}') as paths
		from project p where p.id = ${project.id}`;
	const config = withDefaults(row?.config_json ?? null, project.repo);
	const files = (row?.paths ?? []).map((path) => ({ path }));
	const path = file
		? files.some((f) => f.path === file)
			? file
			: undefined
		: config.backlog.find((p) => files.some((f) => f.path === p));
	if (!path) throw new Error(`This project has no ${file ?? 'backlog'} to edit.`);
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

export async function edit(
	user: SessionUser,
	project: ProjectRow,
	op: Op,
	base: string | null,
	file: string | null = null
): Promise<EditResult> {
	const [t, batching] = await Promise.all([target(project, file), batchPref(user.id)]);
	const itemId = op.op === 'add' ? op.item.id : op.id;
	// Batch mode (PM25): the project allows it and this person chose it.
	if (t.batchEdits && batching)
		return { kind: 'queued', count: await queue(project.id, user.id, op, base, file) };
	return perform(user, project, t, (gh, t) => applyEdit(gh, t, op, base), {
		op: opName(op),
		item: itemId
	});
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
	const t = await targetAt(project, path);
	return perform(user, project, t, (gh, t) => applyChange(gh, t, change, base), log);
}

async function targetAt(project: ProjectRow, path: string): Promise<WriteTarget> {
	const [row] = await db()<
		{ config_json: Config | null }[]
	>`select config_json from project where id = ${project.id}`;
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

/** An edit_log row: the operation, the item, and who made it when not the acting user. */
interface LogEntry {
	op: string;
	item: string;
	user?: string;
	/** The acceptance rule that covered the item (PM68). */
	rule?: string | null;
}

/** `user` is null when no person is acting (PM68's automatic acceptance): the App then writes. */
async function perform(
	user: SessionUser | null,
	project: ProjectRow,
	t: WriteTarget,
	run: (gh: ReturnType<typeof userClient>, t: WriteTarget) => Promise<WriteResult>,
	/** What to record: one edit, or (for a batch) the edits it applied, read after the write. */
	log: LogEntry | (() => LogEntry[])
): Promise<WriteResult & { lagging?: boolean }> {
	const gh = user ? userClient(user.id) : installationClient(project.installationId);
	const entries = () => {
		const list = typeof log === 'function' ? log() : [log];
		return list.length ? list : [{ op: 'batch', item: '' }];
	};
	const failed = async (error: string) => {
		for (const l of entries())
			await db()`insert into edit_log (project_id, user_id, item_id, op, error)
				values (${project.id}, ${l.user ?? user?.id ?? null}, ${l.item}, ${l.op}, ${error})`;
	};
	let result: WriteResult;
	try {
		result = await run(gh, {
			...t,
			// An acceptance no person made (PM68) is neither approved nor recorded, so it waits for a
			// person, and so does a pull request that holds one: there is nobody whose access to check.
			wrote: user ? (sha) => recordCommit(project.id, sha) : undefined,
			approver: user
				? await approverFor(project, () => [user.id, ...entries().map((l) => l.user ?? user.id)])
				: null
		});
	} catch (e) {
		await failed(String(e));
		throw e;
	}

	if (result.kind === 'merged' || result.kind === 'pending') {
		for (const l of entries()) {
			const [row] = await db()<{ id: string }[]>`
				insert into edit_log (project_id, user_id, item_id, op, base_oid, commit_oid, pr_number)
				values (${project.id}, ${l.user ?? user?.id ?? null}, ${l.item}, ${l.op}, ${result.baseOid}, ${result.commit}, ${result.pr})
				returning id`;
			// Before migration 017 there is nowhere to say which rule, and the edit still counts.
			if (l.rule)
				await db()`update edit_log set rule = ${l.rule} where id = ${row.id}`.catch((e) => {
					if (!missingSchema(e)) throw e;
				});
		}
		if (result.kind === 'pending') {
			// The PR stays open: describe every edit it holds.
			const edits = await db()<{ op: string; item_id: string; login: string; at: Date }[]>`
				select e.op, e.item_id, coalesce(u.github_login, u.name) as login, e.at from edit_log e
				left join app_user u on u.id = e.user_id
				where e.project_id = ${project.id} and e.pr_number = ${result.pr} and e.error is null order by e.at`;
			await gh.send('PATCH', `/repos/${project.owner}/${project.repo}/pulls/${result.pr}`, {
				body: prBody(
					edits.map((e) => ({
						message: logMessage(e.op, e.item_id),
						by: e.login ?? (e.op === 'accept' ? 'the accept setting' : null),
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
		await db()`update project set edit_state = ${state.state}, edit_detail = ${state.detail}, edit_pr = ${state.pr}
			where id = ${project.id}`;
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
	>`select edit_pr from project where id = ${project.id}`;
	if (!row?.edit_pr) return { ok: false, detail: 'There is no open edits PR.' };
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
		let why = res.body?.message ?? `GitHub said ${res.status}`;
		const approver = wantsReview(why) ? await approverFor(project, () => [user.id]) : null;
		if (approver) {
			const r = await approveAndMerge(approver, repo, number, merge);
			if ('merged' in r) merged = r.merged;
			else why += `. Project Magic couldn’t approve it: ${r.why}`;
		}
		if (!merged) return { ok: false, detail: why };
	}
	await gh.send('DELETE', `${repo}/git/refs/heads/${EDIT_BRANCH}`);
	await db()`update project set edit_state = null, edit_detail = null, edit_pr = null where id = ${project.id}`;
	if (merged) await caughtUp(project, (await target(project)).main, merged);
	return { ok: true, detail: `Merged PR #${row.edit_pr}.` };
}

export interface SaveResult {
	/** Edits written in the commit, and edits left pending because their item changed. */
	saved: number;
	conflicts: number;
	detail: string | null;
}

/**
 * Saves the pending edits (PM25): each file's batch, in order, as one commit on the edits branch
 * and one PR, as a single edit would. Edits are claimed first so two saves never take the same
 * ones. An edit whose item changed on main is left pending, flagged, and the others are saved.
 * `by` is who pressed Save; otherwise the edits' first author acts, with their token.
 */
export async function savePending(
	project: ProjectRow,
	by: SessionUser | null = null
): Promise<SaveResult> {
	const claimed = await db()<
		{ id: string; user_id: string; file: string | null; op: Op; base: string | null }[]
	>`update pending_edit set claimed_at = now()
		where project_id = ${project.id} and conflict is null
		and (claimed_at is null or claimed_at < now() - interval '3 minutes')
		returning id, user_id, file, op, base`;
	const edits = claimed.map((r) => ({
		id: Number(r.id),
		file: r.file,
		op: r.op,
		base: r.base,
		user: r.user_id
	}));
	edits.sort((a, b) => a.id - b.id);
	const out: SaveResult = { saved: 0, conflicts: 0, detail: null };
	const release = (ids: number[]) =>
		ids.length
			? db()`update pending_edit set claimed_at = null where id in ${db()(ids)}`
			: Promise.resolve();

	for (const file of new Set(edits.map((e) => e.file))) {
		const batch = edits.filter((e) => e.file === file);
		const ids = batch.map((e) => e.id);
		try {
			const user = by ?? (await userById(batch[0].user));
			if (!user) throw new Error('The person who made these edits is no longer a user.');
			const t = await target(project, file);
			let applied: number[] = [];
			let conflicts: { id: number; detail: string }[] = [];
			const result = await perform(
				user,
				project,
				t,
				(gh, t) =>
					applyChange(gh, t, {
						apply: (text) => {
							const r = applyBatch(text, batch);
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
				if (applied.length) await db()`delete from pending_edit where id in ${db()(applied)}`;
				for (const c of conflicts)
					await db()`update pending_edit set conflict = ${c.detail}, claimed_at = null where id = ${c.id}`;
				out.saved += applied.length;
				out.conflicts += conflicts.length;
			} else {
				await release(ids);
				out.detail = result.kind === 'blocked' || result.kind === 'refused' ? result.detail : null;
			}
		} catch (e) {
			await release(ids);
			out.detail = e instanceof Error ? e.message : String(e);
			if (e instanceof ReauthRequired) throw e;
			await failed('pending save', { projectId: project.id }, e);
		}
	}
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
			.map((p, id) => ({
				id,
				rule: p.rule,
				base: p.item.source,
				op: {
					op: 'edit' as const,
					id: p.item.id,
					change: statusChange(p.item, 'done'),
					accepted: true
				}
			}));
		let applied: number[] = [];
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
 * the comment is skipped: the comment is already in the backlog.
 */
export async function commentOnPrs(
	user: SessionUser,
	project: ProjectRow,
	prs: { number: number; state: string; branch: string }[],
	item: { id: string; url: string },
	text: string
): Promise<number> {
	const open = prs.filter((p) => p.state === 'OPEN' && p.branch !== EDIT_BRANCH);
	if (!open.length) return 0;
	const gh = userClient(user.id);
	const body = `${text.trim()}\n\n— @${user.githubLogin} on [${item.id}](${item.url}) in Project Magic. It is also in the backlog, with \`Comment:\` set.`;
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
		select count(*)::int as n from edit_log
		where project_id = ${projectId} and item_id = ${itemId} and op = 'add' and error is null
		and at > now() - interval '1 minute'`;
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
