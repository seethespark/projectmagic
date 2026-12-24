// A change to one Backlog.md task from the app (specs/backlog-md.md §6): the same branch and pull
// request as an edit to backlog.md, to that task's file alone.
import { createHash } from 'node:crypto';
import { columnStatus } from '#lib/core/task-edit.ts';
import { editablePath } from '#lib/core/task-backlog.ts';
import { parseTaskFile } from '#lib/core/task-folder.ts';
import { writeTask, type TaskChange, type TaskWrite } from '#lib/core/task-write.ts';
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
