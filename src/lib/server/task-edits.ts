// A change to one Backlog.md task from the app (specs/backlog-md.md §6): the same branch and pull
// request as an edit to backlog.md, to that task's file alone.
import { createHash } from 'node:crypto';
import { columnStatus } from '#lib/core/task-edit.ts';
import { editablePath } from '#lib/core/task-backlog.ts';
import { parseTaskFile } from '#lib/core/task-folder.ts';
import {
	writeNewTask,
	writeTask,
	type NewTask,
	type TaskChange,
	type TaskWrite
} from '#lib/core/task-write.ts';
import {
	newTaskId,
	newTaskPath,
	nextTaskNumber,
	removedPath,
	usablePrefix,
	type TaskSetup
} from '#lib/core/task-add.ts';
import { EDIT_BRANCH } from '#lib/core/branchref.ts';
import { parseConfig } from '#lib/core/config.ts';
import { installationClient } from './github-app.ts';
import { taskFileNames } from './task-sync.ts';
import { db } from './db.ts';
import { SpliceError } from '#lib/core/splice.ts';
import { sayCode } from '#lib/text.ts';
import { problem } from '#lib/core/problem.ts';
import { planOf } from './plans.ts';
import { syncInBackground } from './sync-runner.ts';
import { blobText, editFileAs } from './edits.ts';
import { mayNow } from './approve-edits.ts';
import { Question, WriteError, type WriteResult } from './write.ts';
import type { SessionUser } from './users.ts';
import type { ProjectRow } from './projects.ts';

export interface TaskEdit {
	id: string;
	path: string;
	/** The blob id the form opened; null applies to the file as it is, as a Board drop does. */
	base: string | null;
	change: TaskChange;
	/** The person has said to finish with criteria unchecked. */
	allowOpen: boolean;
	/** The team's statuses, from our copy of their configuration. */
	statuses: string[];
}

export type TaskEditResult =
	| (WriteResult & { lagging?: boolean })
	| { kind: 'open-criteria' }
	/** The file changed since the form was opened: what it was, is now, and would become. */
	| { kind: 'changed'; blob: string; was: string | null; theirs: string; mine: string | null };

const blobOid = (text: string) =>
	createHash('sha1')
		.update(`blob ${Buffer.byteLength(text)}\0${text}`)
		.digest('hex');

const REFUSALS = {
	size: 'task.too_large',
	'front-matter': 'task.unreadable',
	yaml: 'task.unreadable',
	'repeated-key': 'task.unreadable',
	value: 'task.bad_value',
	markers: 'task.markers',
	comment: 'task.comment',
	'old-comments': 'task.old_comments',
	'line-endings': 'task.line_endings',
	'open-criteria': 'task.open_criteria',
	check: 'task.not_saved'
} as const satisfies Record<Extract<TaskWrite, { ok: false }>['reason'], string>;

class OpenCriteria extends Question {}

export async function editTask(
	user: SessionUser,
	project: ProjectRow,
	edit: TaskEdit
): Promise<TaskEditResult> {
	if (!editablePath(edit.path) || !(await planOf(project.tenantId)).flags.backlog_md)
		throw new WriteError(sayCode('item.read_only'));
	const mayAccept = !user.byEmail || (await mayNow(user.id, project, 'accept'));
	const done = columnStatus('done', edit.statuses)?.toLowerCase();
	const ctx = { statuses: edit.statuses, now: new Date(), allowOpen: edit.allowOpen };
	let theirs: string | null = null;
	try {
		const result = await editFileAs(
			user,
			project,
			edit.path,
			{
				gone: sayCode('task.moved'),
				current: (text) => {
					theirs = text;
					return blobOid(text);
				},
				apply: (text) => {
					const read = parseTaskFile(text, { folder: 'tasks', statuses: edit.statuses });
					if (!read.ok) throw new SpliceError(problem('task.unreadable'));
					if (read.task.id !== edit.id) throw new SpliceError(problem('task.moved'));
					// Finishing a task, or reopening a finished one, is an acceptance (PM70).
					const status = edit.change.status?.toLowerCase();
					if (!mayAccept && status && (status === done) !== read.task.done)
						throw new SpliceError(problem('accept.ask_admin'));
					const next = writeTask(text, edit.change, ctx);
					if (next.ok) return next.text;
					if (next.reason === 'open-criteria') throw new OpenCriteria();
					throw new SpliceError(problem(REFUSALS[next.reason]));
				},
				describe: () => `Backlog: ${edit.change.comment ? 'comment' : 'edit'} ${edit.id}`
			},
			edit.base,
			{ op: edit.change.comment ? 'comment' : 'edit', item: edit.id }
		);
		// A file that has gone comes back as a refusal: our copy is behind (§6.2).
		if (result.kind === 'refused' && result.detail === sayCode('task.moved'))
			syncInBackground(project.id, 'edit');
		if (result.kind !== 'conflict') return result;
		const was = await blobText(user, project, edit.base!);
		const mine = writeTask(theirs!, edit.change, { ...ctx, allowOpen: true });
		return {
			kind: 'changed',
			blob: blobOid(theirs!),
			was,
			theirs: theirs!,
			mine: mine.ok ? mine.text : null
		};
	} catch (e) {
		if (e instanceof OpenCriteria) return { kind: 'open-criteria' };
		// Our copy is behind: read the folder again (§6.2).
		if (e instanceof WriteError && e.message === sayCode('task.moved'))
			syncInBackground(project.id, 'edit');
		throw e;
	}
}

/**
 * Adds a task (§6.3). The number comes from the folder's file names on main and on the edits branch
 * as they are now, and every id already read from a branch. Two adds at the same moment can still
 * take one number, in two files, as two branches can with Backlog.md itself.
 */
export async function addTask(
	user: SessionUser,
	project: ProjectRow,
	task: Omit<NewTask, 'id' | 'status'>,
	setup: TaskSetup | null,
	usedIds: string[]
): Promise<WriteResult & { id: string; lagging?: boolean }> {
	if (!setup || !(await planOf(project.tenantId)).flags.backlog_md)
		throw new WriteError(sayCode('item.read_only'));
	if (!usablePrefix(setup.prefix)) throw new WriteError(sayCode('task.prefix'));
	const [row] = await db()<{ main: string | null }[]>`
		select config_json->>'main' as main from project where project_id = ${project.id}`;
	const main =
		row?.main ?? parseConfig(null, { name: project.repo, defaultBranch: 'main' }).config.main;
	const names = await taskFileNames(
		installationClient(project.installationId),
		project,
		[main, EDIT_BRANCH],
		setup.dir
	);
	const id = newTaskId(setup, nextTaskNumber(setup.prefix, names, usedIds));
	const path = newTaskPath(setup, id, task.title);
	// A folder that steers agents or workflows is never written, whatever their config says.
	if (!editablePath(path)) throw new WriteError(sayCode('item.read_only'));
	const made = writeNewTask({ ...task, id, status: setup.status }, new Date());
	if (!made.ok) throw new WriteError(sayCode(REFUSALS[made.reason]));
	const result = await editFileAs(
		user,
		project,
		path,
		{
			create: '',
			onlyNew: sayCode('task.exists'),
			apply: () => made.text,
			describe: () => `Backlog: add ${id}`
		},
		null,
		{ op: 'add', item: id }
	);
	return { ...result, id };
}

/**
 * Removes a task as Backlog.md's archive does (§6.4): its file moves, unchanged, to `completed/`
 * when done and `archive/tasks/` otherwise. `base` is the blob the person was looking at.
 */
export async function removeTask(
	user: SessionUser,
	project: ProjectRow,
	task: { id: string; path: string; base: string; statuses: string[] }
): Promise<WriteResult & { lagging?: boolean }> {
	if (!editablePath(task.path) || !(await planOf(project.tenantId)).flags.backlog_md)
		throw new WriteError(sayCode('item.read_only'));
	let theirs = '';
	const result = await editFileAs(
		user,
		project,
		task.path,
		{
			gone: sayCode('task.moved'),
			current: (text) => {
				theirs = text;
				return blobOid(text);
			},
			apply: (text) => text,
			move: {
				taken: sayCode('task.archived_already'),
				to: (text) => {
					const read = parseTaskFile(text, { folder: 'tasks', statuses: task.statuses });
					if (!read.ok) throw new SpliceError(problem('task.unreadable'));
					if (read.task.id !== task.id) throw new SpliceError(problem('task.moved'));
					return removedPath(task.path, read.task.done);
				}
			},
			describe: () => `Backlog: remove ${task.id}`
		},
		task.base,
		{ op: 'remove', item: task.id }
	);
	// Changed or gone since they looked: nothing moved, and our copy is behind.
	const gone = result.kind === 'refused' && result.detail === sayCode('task.moved');
	if (result.kind !== 'conflict' && !gone) return result;
	syncInBackground(project.id, 'edit');
	// Still this task, only edited: trying again can't work, the form has to be opened again.
	const read = gone ? null : parseTaskFile(theirs, { folder: 'tasks', statuses: task.statuses });
	const code = read?.ok && read.task.id === task.id ? 'task.changed' : 'task.moved';
	return { kind: 'refused', detail: sayCode(code) };
}
