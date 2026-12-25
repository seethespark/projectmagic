// What the app offers on a Backlog.md task (specs/backlog-md.md §6): the values a form starts from,
// what it changed, and which of the team's statuses a Board column means. Pure.
import { normaliseStatus } from './meta.ts';
import type { TaskChange } from './task-write.ts';

/** A task's file and what it holds, kept with the parsed item. */
export interface TaskInfo {
	path: string;
	/** The file's git blob id, which a form remembers to notice a change underneath it. */
	blob: string;
	title: string;
	/** The team's own word. */
	status: string;
	assignees: string[];
	priority: string | null;
	labels: string[];
	body: string;
}

export interface TaskValues {
	title: string;
	status: string;
	/** One to a line, as a name may hold a comma. */
	assignees: string;
	priority: string;
	labels: string;
	body: string;
}

export const taskValues = (t: TaskInfo): TaskValues => ({
	title: t.title,
	status: t.status,
	assignees: t.assignees.join('\n'),
	priority: t.priority ?? '',
	labels: t.labels.join('\n'),
	body: t.body
});

export interface NewTaskValues {
	title: string;
	description: string;
	assignees: string;
	priority: string;
	labels: string;
}

/** A new task's form as what its file takes. */
export const newTask = (v: NewTaskValues) => ({
	title: unix(v.title),
	description: unix(v.description),
	assignees: lines(v.assignees),
	priority: unix(v.priority),
	labels: lines(v.labels)
});

/** The values a form says it opened with, or null if it doesn't say. */
export function openedValues(json: string): TaskValues | null {
	try {
		const v = JSON.parse(json) as Record<string, unknown>;
		const keys = ['title', 'status', 'assignees', 'priority', 'labels', 'body'] as const;
		return keys.every((k) => typeof v?.[k] === 'string') ? (v as unknown as TaskValues) : null;
	} catch {
		return null;
	}
}

const lines = (s: string) =>
	s
		.split('\n')
		.map((l) => l.trim())
		.filter(Boolean);
const unix = (s: string) => s.replace(/\r\n?/g, '\n').trim();

/** Only what differs from what the form started with, so an untouched field is never rewritten. */
export function taskChange(was: TaskValues, v: TaskValues): TaskChange {
	const differs = (k: keyof TaskValues) => unix(v[k]) !== unix(was[k]);
	return {
		...(differs('title') ? { title: unix(v.title) } : {}),
		...(differs('status') ? { status: v.status } : {}),
		...(differs('assignees') ? { assignees: lines(v.assignees) } : {}),
		...(differs('priority') ? { priority: unix(v.priority) || null } : {}),
		...(differs('labels') ? { labels: lines(v.labels) } : {}),
		...(differs('body') ? { body: unix(v.body) } : {})
	};
}

/**
 * The team's status for a Board column (§3's table), or null when they have none. Done is their
 * last one, whatever its name; `built` is ours alone.
 */
export function columnStatus(column: string, statuses: string[]): string | null {
	if (column === 'done') return statuses.at(-1) ?? null;
	if (column === 'built') return null;
	return (
		statuses
			.slice(0, -1)
			.find(
				(s) => normaliseStatus(s) === column || (column === 'todo' && s.toLowerCase() === 'to do')
			) ?? null
	);
}
