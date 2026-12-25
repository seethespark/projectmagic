// A Backlog.md task folder (specs/backlog-md.md): one markdown file a task, YAML at the top.
// Phase 1 reads only. Pure: the files' text goes in, tasks come out.
import { parse } from 'yaml';
import { normaliseStatus, type Status } from './meta.ts';

export interface TaskFolderConfig {
	/** Where the folder may be, the first that exists winning. */
	directories: string[];
	/** The team's statuses, in order; the last one means done. */
	statuses: string[];
	defaultStatus: string;
	prefix: string;
	/** `zero_padded_ids`: the fewest digits in an id's number, 0 for none. */
	padded: number;
}

export interface TaskFile {
	/** As the team writes it: `TASK-12`, `back-834.3`. */
	id: string;
	title: string;
	body: string;
	/** null when we have no status for what was written, as for an item with no meta line. */
	status: Status | null;
	statusRaw: string;
	done: boolean;
	waitsOn: string[];
	/** Every assignee, as written. */
	assignees: string[];
	/** The one `For:` path: the first person, or else the first agent. */
	for: string | null;
	priority: string | null;
	labels: string[];
	parent: string | null;
	history: { at: string; status: string }[];
	completed: string | null;
	updated: string | null;
}

export type TaskRead =
	| { ok: true; task: TaskFile }
	| { ok: false; reason: 'size' | 'front-matter' | 'yaml' | 'id' | 'title' };

export interface Finished {
	at: string;
	/** Taken from `updated_date`, which any later edit moves. */
	approximate: boolean;
}

export const TASK_FILE_ID = /^[A-Za-z]{1,10}-[0-9]+(\.[0-9]+)*$/;
export const MAX_TASK_BYTES = 64 * 1024;
/** What is parsed as YAML is kept small: any connected repository supplies it, and the parser's
 * time grows with the square of the number of keys. */
export const MAX_YAML_BYTES = 16 * 1024;
/** Longer than any login or folder is. Trimming a longer run of one character takes too long. */
const MAX_NAME = 200;
const DEFAULT_STATUSES = ['To Do', 'In Progress', 'Done'];
export const FRONT_MATTER = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(\r?\n|$)/;

type Record_ = Record<string, unknown>;

const bytes = (s: string) => new TextEncoder().encode(s).length;

/** A YAML mapping, or null. Every value is read as written, so `1.10` stays `1.10`. The library's
 * limit on aliases stops one that expands without end; its check for repeated keys is too slow. */
function mapping(text: string): Record_ | null {
	if (bytes(text) > MAX_YAML_BYTES) return null;
	try {
		const value: unknown = parse(text, {
			// A warning would quote the file into our logs.
			logLevel: 'error',
			schema: 'failsafe',
			uniqueKeys: false,
			maxAliasCount: 100
		});
		return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record_) : null;
	} catch {
		return null;
	}
}

/** Backlog.md has written `assignee: @name` without the quotes YAML asks for. */
export const BARE_NAME = /^([ \t]*(?:assignee:|reporter:|-)[ \t]+)(@[^\s'"#,[\]{}]+)([ \t\r]*)$/gm;

const frontMatter = (text: string) => mapping(text) ?? mapping(text.replace(BARE_NAME, "$1'$2'$3"));

/** A value that was written: YAML's ways of writing nothing count as nothing. */
function text(v: unknown): string | null {
	const s = typeof v === 'string' ? v.trim() : '';
	return s && !/^(null|Null|NULL|~)$/.test(s) ? s : null;
}

const list = (v: unknown): string[] =>
	(Array.isArray(v) ? v : [v]).map(text).filter((x): x is string => x !== null);

/** A folder inside the repository, without its trailing slash. */
function inside(path: string): string | null {
	if (path.length > MAX_NAME) return null;
	const p = path.replace(/\/+$/, '');
	return p && !p.startsWith('/') && p.split('/').every((s) => s && s !== '..' && s !== '.')
		? p
		: null;
}

/** `backlog.config.yml` at the root, and `config.yml` in the folder; the root's keys win. */
export function parseTaskFolderConfig(
	root: string | null,
	folder: string | null
): TaskFolderConfig {
	const rootKeys = (root !== null && mapping(root)) || {};
	const keys: Record_ = { ...((folder !== null && mapping(folder)) || {}), ...rootKeys };
	const named = text(rootKeys.backlog_directory);
	const directory = named ? inside(named) : null;
	const statuses = Array.isArray(keys.statuses) ? list(keys.statuses) : [];
	const known = statuses.length ? [...new Set(statuses)] : DEFAULT_STATUSES;
	return {
		directories: directory ? [directory] : ['backlog', '.backlog'],
		statuses: known,
		defaultStatus: text(keys.default_status) ?? known[0],
		prefix: text(keys.task_prefix) ?? 'task',
		padded: /^([1-9]|10)$/.test(text(keys.zero_padded_ids) ?? '') ? Number(keys.zero_padded_ids) : 0
	};
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** An assignee as a `For:` path. A known agent's name is its path; anyone else is a person. */
function assigneePath(name: string): string | null {
	const n = name.replace(/^@/, '').toLowerCase().slice(0, MAX_NAME);
	if (n === 'claude') return 'agent.claude';
	if (n === 'codex' || /^gpt-/.test(n)) return 'agent.openai';
	const login = n.replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
	return login ? `person.${login}` : null;
}

function forPath(assignees: string[]): string | null {
	const paths = assignees.map(assigneePath).filter((p): p is string => p !== null);
	return paths.find((p) => p.startsWith('person.')) ?? paths[0] ?? null;
}

export function parseTaskFile(
	source: string,
	from: { folder: 'tasks' | 'completed'; statuses: string[] }
): TaskRead {
	if (bytes(source) > MAX_TASK_BYTES) return { ok: false, reason: 'size' };
	const unmarked = source.replace(/^\uFEFF/, '');
	const front = unmarked.match(FRONT_MATTER);
	if (!front) return { ok: false, reason: 'front-matter' };
	if (bytes(front[1]) > MAX_YAML_BYTES) return { ok: false, reason: 'size' };
	const keys = frontMatter(front[1]);
	if (!keys) return { ok: false, reason: 'yaml' };
	const id = text(keys.id);
	if (!id || !TASK_FILE_ID.test(id)) return { ok: false, reason: 'id' };
	const title = text(keys.title);
	if (!title) return { ok: false, reason: 'title' };

	const statusRaw = text(keys.status) ?? '';
	const last = from.statuses[from.statuses.length - 1];
	const done = from.folder === 'completed' || same(statusRaw, last);
	const named = normaliseStatus(statusRaw);
	// `built` is ours: a Backlog.md status of that name says nothing about a person's check.
	const status = done ? 'done' : named === 'built' || named === 'done' ? null : named;
	const assignees = list(keys.assignee);
	const history = (Array.isArray(keys.workflow_history) ? keys.workflow_history : []).flatMap(
		(e: unknown) => {
			const { at, status } = (e ?? {}) as Record_;
			const [a, s] = [text(at), text(status)];
			return a && s ? [{ at: a, status: s }] : [];
		}
	);
	return {
		ok: true,
		task: {
			id,
			title,
			body: unmarked.slice(front[0].length).trim(),
			status: status ?? (same(statusRaw, 'to do') ? 'todo' : null),
			statusRaw,
			done,
			waitsOn: list(keys.dependencies),
			assignees,
			for: forPath(assignees),
			priority: text(keys.priority),
			labels: list(keys.labels),
			parent: text(keys.parent_task_id),
			history,
			completed: text(keys.completed_date),
			updated: text(keys.updated_date)
		}
	};
}

/** `YYYY-MM-DD`, `YYYY-MM-DD HH:mm` (both UTC) or ISO 8601 with `Z` or an offset, as an instant. */
function instant(value: string | null): string | null {
	const m = value?.match(
		/^(\d{4}-\d\d-\d\d)(?:[ T](\d\d:\d\d(?::\d\d(?:\.\d+)?)?)(Z|[+-]\d\d:?\d\d)?)?$/
	);
	if (!m) return null;
	// A day that doesn't exist would roll over into the next month.
	const day = new Date(`${m[1]}T00:00Z`);
	if (Number.isNaN(day.getTime()) || !day.toISOString().startsWith(m[1])) return null;
	const zone = (m[3] ?? 'Z').replace(/^([+-]\d\d)(\d\d)$/, '$1:$2');
	const date = new Date(`${m[1]}T${m[2] ?? '00:00'}${zone}`);
	return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/** When a done task was finished, as far as its file says (specs/backlog-md.md §3). */
export function finishedDate(task: TaskFile, statuses: string[]): Finished | null {
	if (!task.done) return null;
	const last = statuses[statuses.length - 1];
	// Entries are also added for ticked checkboxes: take the start of the latest unbroken run.
	let start: string | null = null;
	for (let i = task.history.length - 1; i >= 0 && same(task.history[i].status, last); i--)
		start = task.history[i].at;
	const recorded = instant(start) ?? instant(task.completed);
	if (recorded) return { at: recorded, approximate: false };
	const updated = instant(task.updated);
	return updated ? { at: updated, approximate: true } : null;
}
