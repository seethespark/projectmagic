// When each Backlog.md task was finished (specs/backlog-md.md §3): which dates to store and which
// to forget after a sync. A date is stored once and only a reopen changes it. Pure.
import type { Finished } from './task-folder.ts';

export interface TaskSync {
	/** The ids that have a stored date already. */
	stored: string[];
	/** The tasks this sync read; `fileDate` is what the file itself says (finishedDate). */
	read: { id: string; done: boolean; fileDate: Finished | null }[];
	/** False when a time or file limit, or a file that couldn't be parsed, left some unread. */
	complete: boolean;
	/** The ids an earlier sync read as not done. */
	seenOpen: Set<string>;
	/** For each id, the commit just walked on main that last changed its file, and whether it is
	 * the one that made the task done. */
	commits: Map<string, { oid: string; at: string; prNumber: number | null; madeDone: boolean }>;
}

export interface FinishedRow {
	id: string;
	finishedAt: string | null;
	approximate: boolean;
	commitOid: string | null;
	prNumber: number | null;
}

export function planFinished(sync: TaskSync): { add: FinishedRow[]; remove: string[] } {
	const stored = new Set(sync.stored);
	const add = new Map<string, FinishedRow>();
	for (const task of sync.read) {
		if (!task.done || stored.has(task.id)) continue;
		const commit = sync.commits.get(task.id);
		// First seen done isn't always became done: without one of these, the commit is only an edit.
		const seen = commit && (commit.madeDone || sync.seenOpen.has(task.id)) ? commit : null;
		add.set(task.id, {
			id: task.id,
			finishedAt: seen ? seen.at : (task.fileDate?.at ?? null),
			approximate: seen ? false : (task.fileDate?.approximate ?? false),
			commitOid: seen?.oid ?? null,
			prNumber: seen?.prNumber ?? null
		});
	}
	const read = new Map(sync.read.map((t) => [t.id, t.done]));
	// An unread task isn't a reopened one.
	const remove = sync.stored.filter((id) =>
		read.has(id) ? read.get(id) === false : sync.complete
	);
	return { add: [...add.values()], remove };
}
