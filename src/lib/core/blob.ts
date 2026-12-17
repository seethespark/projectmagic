// One file's parse, in the form the sync stores it and the state is assembled from.
import { parseBacklog } from './backlog.ts';
import { parseConfig } from './config.ts';
import { parseEpicsFile } from './epics.ts';
import { parseProgress } from './progress.ts';

/** What is cached for a blob: the parse, in JSON form. */
export function parseBlob(
	kind: 'backlog' | 'progress' | 'config' | 'epics',
	text: string,
	repo: string,
	main: string
) {
	if (kind === 'epics') return { epics: parseEpicsFile(text) };
	if (kind === 'backlog') {
		const b = parseBacklog(text);
		// Each item's source, for the item view's branch diffs (§7.2).
		return {
			...b,
			preambleText: text.slice(b.preamble.start, b.preamble.end),
			items: b.items.map((it) => ({ ...it, source: text.slice(it.start, it.end) }))
		};
	}
	if (kind === 'progress') {
		const p = parseProgress(text);
		return {
			tasks: p.tasks,
			groups: p.groups,
			next: p.next?.number ?? null,
			unknown: p.unknown.map((t) => t.number)
		};
	}
	return parseConfig(text, { name: repo, defaultBranch: main });
}
