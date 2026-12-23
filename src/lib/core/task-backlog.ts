// A task folder's tasks as a backlog (specs/backlog-md.md §3), so the status engine and every view
// read them as they read `backlog.md`. Pure.
import * as m from '#lib/paraglide/messages.js';
import { parseMeta } from './meta.ts';
import type { StoredBacklog } from './state.ts';
import type { TaskFile } from './task-folder.ts';

/** Matches a dependency to a task: without case, or else the one task with the same number, since a
 * team that changes `task_prefix` leaves the old ids behind. */
function resolver(tasks: TaskFile[]) {
	const byId = new Map(tasks.map((t) => [t.id.toLowerCase(), t]));
	const byNumber = new Map<string, TaskFile | null>();
	for (const t of tasks) {
		const n = t.id.slice(t.id.indexOf('-') + 1);
		byNumber.set(n, byNumber.has(n) ? null : t);
	}
	return (id: string): TaskFile | null =>
		byId.get(id.toLowerCase()) ?? byNumber.get(id.slice(id.indexOf('-') + 1)) ?? null;
}

/**
 * `known` are tasks that exist besides these, to resolve dependencies against: main's, when these are
 * only what a branch changed.
 */
export function taskBacklog(
	tasks: TaskFile[],
	notes: string[] = [],
	known: TaskFile[] = []
): StoredBacklog {
	const warn = (message: string) => ({ kind: 'task-folder' as const, line: 0, message });
	const warnings = notes.map(warn);
	const unique = new Map<string, TaskFile>();
	for (const t of tasks) {
		if (unique.has(t.id.toLowerCase()))
			warnings.push(warn(m.task_folder_repeated_id({ id: t.id })));
		else unique.set(t.id.toLowerCase(), t);
	}
	const all = [...unique.values()];
	const find = resolver([...all, ...known.filter((t) => !unique.has(t.id.toLowerCase()))]);
	const items = all.map((t, index) => {
		const open = t.waitsOn.flatMap((id) => {
			const other = find(id);
			return other?.done ? [] : [other?.id ?? id];
		});
		// A value can't hold the separator, or a line break.
		const clean = (s: string) => s.replace(/\s+/g, ' ').replaceAll('·', '-');
		const pairs: [string, string | null][] = [
			['Status', t.status ?? '?'],
			['For', t.for],
			['Waiting', t.done ? null : open.join(', ')],
			['Priority', t.priority],
			['Labels', t.labels.join(', ')]
		];
		const line = pairs
			.flatMap(([key, value]) => (value ? [`**${key}:** ${clean(value)}`] : []))
			.join(' · ');
		const meta = parseMeta(line)!;
		// Their word is shown but not read: their `Done` or `Built` need not mean ours.
		if (!t.status && t.statusRaw) {
			meta.statusRaw = clean(t.statusRaw);
			meta.entries[0].value = meta.statusRaw;
		}
		const title = clean(t.title);
		return {
			id: t.id,
			idKind: 'letter' as const,
			title,
			titleText: title,
			star: false,
			headingJob: null,
			job: null,
			section: null,
			line: 0,
			body: t.body,
			start: index,
			end: index,
			meta,
			metaRange: null,
			source: `### ${t.id} ${title}\n${line}\n\n${t.body}\n`
		};
	});
	return {
		taskFolder: true,
		preamble: { start: 0, end: 0 },
		sections: [],
		items,
		notes: [],
		warnings
	};
}
