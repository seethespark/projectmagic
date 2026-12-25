// Reading a Backlog.md task folder in the sync (specs/backlog-md.md §3). The tasks on main become a
// backlog stored like any other parse, under a path no file can have, and each finished task's date
// is kept. No SvelteKit imports: the GitHub client and the database are passed in.
import { createHash } from 'node:crypto';
import type postgres from 'postgres';
import * as m from '#lib/paraglide/messages.js';
import { AGENT_MARKER, TRACKED_BY } from '#lib/core/scaffold.ts';
import { ID_FOLDERS } from '#lib/core/task-add.ts';
import { planFinished, renamedTasks, type TaskSync } from '#lib/core/task-dating.ts';
import { taskBacklog } from '#lib/core/task-backlog.ts';
import {
	finishedDate,
	parseTaskFile,
	parseTaskFolderConfig,
	type TaskFile
} from '#lib/core/task-folder.ts';
import { GitHubError, type GitHubClient } from './github-client.ts';
import { report } from './report.ts';
import type { StoredBacklog } from '#lib/core/state.ts';
import { renameFinished, saveFinished, storedFinished } from './task-finished.ts';

type Sql = postgres.Sql;

/** Where the sync files the tasks' backlog among a branch's files: a path GitHub can't have. */
export const TASKS_PATH = 'task-folder/';
/** Marks a task folder that `backlog.md` is used instead of, the same way. */
export const IGNORED_PATH = 'task-folder-ignored/';

const MAX_TASKS = 2000;
/** Fetching stops after this, so a folder of slow files can't hold up the sync; so does parsing,
 * timed on its own so that what was fetched is always shown. */
const READ_MS = 20_000;
/** The most finished tasks whose commit is asked for in one sync; the rest are dated from their file. */
const MAX_COMMITS = 25;
const CHUNK = 25;
/** The most of one branch's task files that are read. */
const MAX_BRANCH_FILES = 200;

interface Entry {
	name: string;
	type: string;
	oid: string;
	object?: { entries?: Entry[] } | null;
}

export interface TaskProject {
	id: string;
	owner: string;
	repo: string;
}

interface Listed {
	folder: 'tasks' | 'completed';
	path: string;
	oid: string;
}

const byNumber = (a: Listed, b: Listed) => {
	const n = (p: string) => Number(p.match(/-(\d+(?:\.\d+)?)/)?.[1] ?? 0);
	return n(b.path) - n(a.path);
};

/** Aliased `object(expression:)` lookups in one query; a path that isn't there is null. */
async function objects<T>(
	gh: GitHubClient,
	p: TaskProject,
	expressions: string[],
	shape: string
): Promise<(T | null)[]> {
	const fields = expressions
		.map((e, i) => `o${i}: object(expression: ${JSON.stringify(e)}) { ${shape} }`)
		.join('\n');
	const r = await gh.graphql<{ repository: Record<string, T | null> }>(
		`query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { ${fields} } }`,
		{ owner: p.owner, name: p.repo }
	);
	return expressions.map((_, i) => r.repository[`o${i}`] ?? null);
}

/** The two folders' tree ids, which differ when anything under them does. */
const signature = (entries: Entry[]) =>
	['tasks', 'completed']
		.map((name) => entries.find((e) => e.name === name && e.type === 'tree')?.oid ?? '')
		.join(':');

/** The folder's config and task files at `head`, or null when there is no task folder there. */
async function listFolder(gh: GitHubClient, p: TaskProject, head: string) {
	const [rootFile] = await objects<{ text: string | null }>(
		gh,
		p,
		[`${head}:backlog.config.yml`],
		'... on Blob { text }'
	);
	const root = rootFile?.text ?? null;
	const { directories } = parseTaskFolderConfig(root, null);
	const trees = await objects<{ entries?: Entry[] }>(
		gh,
		p,
		directories.map((d) => `${head}:${d}`),
		'... on Tree { entries { name type oid object { ... on Tree { entries { name type oid } } } } }'
	);
	// Git keeps no empty folder: before the first task there is only the configuration.
	let empty: {
		root: string | null;
		configOid: string | undefined;
		dir: string | undefined;
		signature: string;
		files: Listed[];
	} | null =
		root === null
			? null
			: { root, configOid: undefined, dir: undefined, signature: ':', files: [] };
	for (const [i, tree] of trees.entries()) {
		const entries = tree?.entries ?? [];
		const inside = (folder: 'tasks' | 'completed'): Listed[] =>
			(entries.find((e) => e.name === folder && e.type === 'tree')?.object?.entries ?? [])
				.filter((e) => e.type === 'blob' && e.name.endsWith('.md'))
				.map((e) => ({ folder, path: `${directories[i]}/${folder}/${e.name}`, oid: e.oid }));
		const configOid = entries.find((e) => e.name === 'config.yml' && e.type === 'blob')?.oid;
		if (!entries.some((e) => e.type === 'tree' && (e.name === 'tasks' || e.name === 'completed'))) {
			if (configOid && !empty?.dir)
				empty = { root, configOid, dir: directories[i], signature: ':', files: [] };
			continue;
		}
		return {
			root,
			configOid,
			dir: directories[i] as string | undefined,
			signature: signature(entries),
			// Live tasks first, then finished ones from the newest.
			files: [...inside('tasks').sort(byNumber), ...inside('completed').sort(byNumber)]
		};
	}
	return empty;
}

export async function hasTaskFolder(gh: GitHubClient, p: TaskProject, head: string) {
	return !!(await listFolder(gh, p, head));
}

/** The agent files that still hold the section setup added before the folder was read (PM42). */
async function agentFiles(gh: GitHubClient, p: TaskProject, head: string): Promise<string[]> {
	const names = ['AGENTS.md', 'CLAUDE.md'];
	// Only a note on the health panel, so a failure leaves it out rather than failing the sync.
	const found = await objects<{ text: string | null }>(
		gh,
		p,
		names.map((n) => `${head}:${n}`),
		'... on Blob { text }'
	).catch((e) => {
		report('look for the added section', { projectId: p.id }, e);
		return [];
	});
	// Ours by its heading and what it says of `backlog.md`: a team may write one of its own.
	return names.filter((_, i) => {
		const text = found[i]?.text ?? '';
		return text.includes(`${AGENT_MARKER}\n`) && text.includes(TRACKED_BY);
	});
}

export interface TaskBranch {
	name: string;
	headOid: string;
	/** Commits main hasn't got: fewer of them means a new merge base. */
	ahead: number;
	committedAt: string;
}

type Changed = { folder: 'tasks' | 'completed'; oid: string; path?: string }[];

/** The task files a branch has changed since it left main, by one compare. */
async function changedBy(
	gh: GitHubClient,
	p: TaskProject,
	head: string,
	branch: TaskBranch,
	dir: string
): Promise<Changed> {
	const { body } = await gh.rest<{
		files?: { filename: string; status: string; sha: string }[];
	}>(
		`/repos/${encodeURIComponent(p.owner)}/${encodeURIComponent(p.repo)}/compare/${head}...${branch.headOid}`
	);
	return (body.files ?? [])
		.flatMap((f) => {
			const folder = (['tasks', 'completed'] as const).find((x) =>
				f.filename.startsWith(`${dir}/${x}/`)
			);
			return folder && f.status !== 'removed' && f.filename.endsWith('.md')
				? [{ folder, oid: f.sha, path: f.filename }]
				: [];
		})
		.slice(0, MAX_BRANCH_FILES);
}

/**
 * Each differing branch's changed task files, newest branch first. A list is kept (with the other
 * cached GitHub text) until the branch's head or merge base moves, so a branch is compared once.
 * `unread` counts those there was no time for, or that GitHub failed to give.
 */
async function branchChanges(
	gh: GitHubClient,
	sql: Sql,
	p: TaskProject,
	head: string,
	listed: { dir: string; signature: string },
	branches: TaskBranch[],
	outOfTime: () => boolean
) {
	const changes: { name: string; files: Changed }[] = [];
	const newest = [...branches].sort((a, b) => b.committedAt.localeCompare(a.committedAt));
	const trees = await objects<{ entries?: Entry[] }>(
		gh,
		p,
		newest.map((b) => `${b.headOid}:${listed.dir}`),
		'... on Tree { entries { name type oid } }'
	).catch((e) => {
		report('read a branch’s tasks', { projectId: p.id }, e);
		return null;
	});
	if (!trees) return { changes, unread: newest.length };
	const differing = newest.flatMap((branch, i) => {
		const tree = trees[i];
		return tree && signature(tree.entries ?? []) !== listed.signature
			? [{ branch, key: `changed2:${p.id}:${branch.headOid}:${branch.ahead}:${listed.dir}` }]
			: [];
	});
	if (!differing.length) return { changes, unread: 0 };
	const kept = new Map(
		(
			await sql<{ oid: string; text: string }[]>`
				select oid, text from cache.blob_text where oid in ${sql(differing.map((d) => d.key))}`
		).map((r) => [r.oid, JSON.parse(r.text) as Changed])
	);
	let unread = 0;
	for (const { branch, key } of differing) {
		let files = kept.get(key);
		if (!files) {
			if (outOfTime()) {
				unread++;
				continue;
			}
			try {
				files = await changedBy(gh, p, head, branch, listed.dir);
			} catch (e) {
				// A branch with no history in common with main never compares, so keep that answer.
				if (e instanceof GitHubError && e.status === 404 && /no common ancestor/i.test(e.message))
					files = [];
				else {
					report('read a branch’s tasks', { projectId: p.id }, e);
					unread++;
					continue;
				}
			}
			await sql`insert into cache.blob_text (oid, text) values (${key}, ${JSON.stringify(files)})
				on conflict do nothing`;
		}
		if (files.length) changes.push({ name: branch.name, files });
	}
	return { changes, unread };
}

/** The files' text by blob id, from the cache or else GitHub, until the time is up. */
async function texts(
	gh: GitHubClient,
	sql: Sql,
	p: TaskProject,
	oids: string[],
	outOfTime: () => boolean
): Promise<Map<string, string>> {
	const out = new Map<string, string>();
	if (!oids.length) return out;
	for (const r of await sql<{ oid: string; text: string }[]>`
		select oid, text from cache.blob_text where oid in ${sql(oids)}`)
		out.set(r.oid, r.text);
	const missing = [...new Set(oids.filter((o) => !out.has(o)))];
	for (let i = 0; i < missing.length && !outOfTime(); i += CHUNK) {
		const chunk = missing.slice(i, i + CHUNK);
		const blobs = await objects<{ text: string | null }>(gh, p, chunk, '... on Blob { text }');
		const rows = chunk.flatMap((oid, j) => {
			const text = blobs[j]?.text;
			// Postgres holds no NUL byte, and no task file has one.
			return typeof text === 'string' && !text.includes('\0') ? [{ oid, text }] : [];
		});
		for (const r of rows) out.set(r.oid, r.text);
		if (rows.length) await sql`insert into cache.blob_text ${sql(rows)} on conflict do nothing`;
	}
	return out;
}

/** The commit that last changed `path` on main, and its pull request. */
async function lastCommit(gh: GitHubClient, p: TaskProject, head: string, path: string) {
	const { body } = await gh.rest<{ sha: string; commit: { committer: { date: string } } }[]>(
		`/repos/${encodeURIComponent(p.owner)}/${encodeURIComponent(p.repo)}/commits?sha=${head}&path=${encodeURIComponent(path)}&per_page=1`
	);
	const c = body[0];
	if (!c) return null;
	const [commit] = await objects<{ associatedPullRequests?: { nodes: { number: number }[] } }>(
		gh,
		p,
		[c.sha],
		'... on Commit { associatedPullRequests(first: 1) { nodes { number } } }'
	);
	return {
		oid: c.sha,
		at: c.commit.committer.date,
		prNumber: commit?.associatedPullRequests?.nodes[0]?.number ?? null,
		madeDone: true
	};
}

/** The file names in a task folder's id folders at each ref, for a new task's number (§6.3). */
export async function taskFileNames(
	gh: GitHubClient,
	p: TaskProject,
	refs: string[],
	dir: string
): Promise<string[]> {
	const trees = await objects<{ entries?: { name: string }[] }>(
		gh,
		p,
		refs.flatMap((ref) => ID_FOLDERS.map((f) => `${ref}:${dir}/${f}`)),
		'... on Tree { entries { name } }'
	);
	return trees.flatMap((t) => (t?.entries ?? []).map((e) => e.name));
}

/** Files a task folder's backlog as a parse, under an id of its own content. */
async function storeParse(sql: Sql, backlog: StoredBacklog, parserVersion: number) {
	const json = JSON.stringify(backlog);
	const oid = `tasks:${createHash('sha256').update(json).digest('hex')}`;
	await sql`insert into cache.blob_parse (oid, kind, parsed_json, parser_version)
		values (${oid}, 'backlog', ${sql.json(JSON.parse(json))}, ${parserVersion})
		on conflict (oid, kind) do update
		set parsed_json = excluded.parsed_json, parser_version = greatest(cache.blob_parse.parser_version, excluded.parser_version)`;
	return oid;
}

/** What the last sync read, kept in the history cursor. `complete` is false after a partial read. */
async function lastRead(sql: Sql, projectId: string) {
	const [row] = await sql<
		{
			last_commit_oid: string | null;
			present_json: Record<string, { task?: boolean; done: boolean }>;
		}[]
	>`select last_commit_oid, present_json from cache.history_cursor where project_id = ${projectId}`;
	const entries = Object.entries(row?.present_json ?? {}).filter(([, v]) => v.task);
	return {
		complete: !!row?.last_commit_oid && entries.length > 0,
		done: new Map(entries.map(([id, v]) => [id, v.done]))
	};
}

/** Forgets what reading a task folder kept, when a project stops being read from one. */
export async function forgetTasks(sql: Sql, projectId: string): Promise<void> {
	const gone = await sql`delete from cache.history_cursor where project_id = ${projectId}
		and jsonb_path_exists(present_json, '$.*.task') returning 1`;
	if (gone.length) await sql`delete from cache.task_finished where project_id = ${projectId}`;
}

/**
 * Reads the task folder on main at `head`. Returns the id of the stored backlog and whether every
 * file was read, or null when the repository has no task folder.
 */
export async function syncTasks(
	gh: GitHubClient,
	sql: Sql,
	project: TaskProject,
	head: string,
	parserVersion: number,
	{ readMs = READ_MS, clock = () => performance.now(), branches = [] as TaskBranch[] } = {}
): Promise<{ oid: string; complete: boolean; branches: Map<string, string> } | null> {
	const listed = await listFolder(gh, project, head);
	if (!listed) return null;
	const limit = () => {
		const deadline = clock() + readMs;
		return () => clock() > deadline;
	};
	const files = listed.files.slice(0, MAX_TASKS);
	const read = await texts(
		gh,
		sql,
		project,
		[...(listed.configOid ? [listed.configOid] : []), ...files.map((f) => f.oid)],
		limit()
	);
	const config = parseTaskFolderConfig(
		listed.root,
		(listed.configOid && read.get(listed.configOid)) || null
	);

	const tasks: (TaskFile & { path: string; blob: string })[] = [];
	const unread: string[] = [];
	let cut = 0;
	const outOfTime = limit();
	for (const f of files) {
		const source = read.get(f.oid);
		if (source === undefined || outOfTime()) {
			cut++;
			continue;
		}
		const r = parseTaskFile(source, { folder: f.folder, statuses: config.statuses });
		if (r.ok) tasks.push({ ...r.task, path: f.path, blob: f.oid });
		else unread.push(f.path);
	}
	const over = listed.files.length - files.length;
	const complete = !cut && !over && !unread.length;
	// A task is newly done when the last sync read it as open, or read everything and not it.
	const before = await lastRead(sql, project.id);
	let stored = await storedFinished(sql, project.id);
	const renamed = renamedTasks(
		[...before.done.keys(), ...stored.map((s) => s.id)],
		tasks.map((t) => t.id)
	);
	if (renamed.size) {
		await renameFinished(sql, project.id, renamed);
		stored = stored.map((s) => ({ ...s, id: renamed.get(s.id) ?? s.id }));
		before.done = new Map([...before.done].map(([id, done]) => [renamed.get(id) ?? id, done]));
	}
	const dated = new Set(stored.map((s) => s.id));
	const commits: TaskSync['commits'] = new Map();
	for (const t of tasks) {
		if (commits.size >= MAX_COMMITS) break;
		const was = before.done.get(t.id);
		const newly = was === false || (was === undefined && before.complete);
		if (!t.done || !newly || dated.has(t.id)) continue;
		const commit = await lastCommit(gh, project, head, t.path);
		if (commit) commits.set(t.id, commit);
	}
	await saveFinished(
		sql,
		project.id,
		planFinished({
			stored,
			read: tasks.map((t) => ({
				id: t.id,
				done: t.done,
				fileDate: finishedDate(t, config.statuses)
			})),
			complete,
			seenOpen: new Set([...before.done].filter(([, done]) => !done).map(([id]) => id)),
			commits
		})
	);

	// Only a note on a branch, so a failure leaves that branch showing main's tasks.
	const { dir } = listed;
	const { changes, unread: notRead } =
		dir && branches.length
			? await branchChanges(
					gh,
					sql,
					project,
					head,
					{ dir, signature: listed.signature },
					branches,
					limit()
				)
			: { changes: [], unread: 0 };
	let branchesLeft = notRead;
	const outOfTextTime = limit();
	const sources = await texts(
		gh,
		sql,
		project,
		changes.flatMap((c) => c.files.map((f) => f.oid)),
		outOfTextTime
	).catch((e) => {
		report('read a branch’s tasks', { projectId: project.id }, e);
		return new Map<string, string>();
	});
	const changedOids = new Map<string, string>();
	for (const { name, files } of changes) {
		if (files.some((f) => !sources.has(f.oid))) branchesLeft++;
		const changed = files.flatMap((f) => {
			const source = sources.get(f.oid);
			const r =
				source === undefined
					? null
					: parseTaskFile(source, { folder: f.folder, statuses: config.statuses });
			return r?.ok ? [{ ...r.task, path: f.path, blob: f.oid }] : [];
		});
		if (changed.length)
			changedOids.set(name, await storeParse(sql, taskBacklog(changed, [], tasks), parserVersion));
	}

	const sections = await agentFiles(gh, project, head);
	const backlog = taskBacklog(tasks, [
		...sections.map((file) => m.task_folder_agent_section({ file })),
		...(cut ? [m.task_folder_cut_short({ count: cut })] : []),
		...(over ? [m.task_folder_over_limit({ count: over })] : []),
		...(branchesLeft ? [m.task_folder_branches_unread({ count: branchesLeft })] : []),
		...unread.slice(0, 20).map((path) => m.task_folder_unread({ path }))
	]);

	backlog.taskStatuses = config.statuses;
	backlog.taskSetup = {
		dir: listed.dir ?? config.directories[0],
		prefix: config.prefix,
		padded: config.padded,
		status: config.defaultStatus
	};
	const oid = await storeParse(sql, backlog, parserVersion);

	// What was not reached keeps what the last sync knew of it.
	const present = {
		...(complete
			? {}
			: Object.fromEntries([...before.done].map(([id, done]) => [id, { task: true, done }]))),
		...Object.fromEntries(tasks.map((t) => [t.id, { task: true, done: t.done }]))
	};
	await sql`insert into cache.history_cursor (project_id, last_commit_oid, present_json)
		values (${project.id}, ${complete ? head : null}, ${sql.json(present)})
		on conflict (project_id) do update set last_commit_oid = excluded.last_commit_oid,
			present_json = excluded.present_json`;
	return { oid, complete, branches: changedOids };
}

/** Deletes a stored copy of a task folder once no project's branch points at it. */
export async function dropTasksParse(sql: Sql, oid: string): Promise<void> {
	await sql`delete from cache.blob_parse where oid = ${oid} and kind = 'backlog'
		and not exists (select 1 from cache.branch_file where oid = ${oid})`;
}
