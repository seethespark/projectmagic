// When each Backlog.md task was finished (specs/backlog-md.md §3): which dates to store and which
// to forget after a sync. A date is stored once and only a reopen changes it. Pure.
import type { Finished } from './task-folder.ts';

export interface TaskSync {
	/** The dates stored already. */
	stored: { id: string; finishedAt: string | null }[];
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

/**
 * The ids that changed only their prefix since the last sync, from old to new: a team that changes
 * `task_prefix` renames every file, and none of that work is new. A number two ids share says nothing.
 */
export function renamedTasks(previous: Iterable<string>, current: string[]): Map<string, string> {
	const known = new Set(previous);
	const present = new Set(current);
	const byNumber = (ids: string[]) => {
		const out = new Map<string, string | null>();
		for (const id of ids) {
			const n = id.slice(id.indexOf('-') + 1);
			out.set(n, out.has(n) ? null : id);
		}
		return out;
	};
	const gone = byNumber([...known].filter((id) => !present.has(id)));
	const fresh = byNumber(current.filter((id) => !known.has(id)));
	return new Map(
		[...gone].flatMap(([n, old]) => {
			const now = fresh.get(n);
			return old && now ? [[old, now] as [string, string]] : [];
		})
	);
}

export function planFinished(sync: TaskSync): { add: FinishedRow[]; remove: string[] } {
	const stored = new Map(sync.stored.map((s) => [s.id, s]));
	const add = new Map<string, FinishedRow>();
	const replaced = new Set<string>();
	for (const task of sync.read) {
		if (!task.done) continue;
		const commit = sync.commits.get(task.id);
		const was = stored.get(task.id);
		if (was) {
			// Reopened and finished again between two syncs: a commit made it done once more, or the
			// file records a later finish than the one stored.
			const again =
				commit?.madeDone ||
				(!!task.fileDate &&
					!task.fileDate.approximate &&
					!!was.finishedAt &&
					task.fileDate.at > was.finishedAt);
			if (!again) continue;
			replaced.add(task.id);
		}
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
	const remove = sync.stored
		.map((s) => s.id)
		.filter((id) => replaced.has(id) || (read.has(id) ? read.get(id) === false : sync.complete));
	return { add: [...add.values()], remove };
}
