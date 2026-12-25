// A new Backlog.md task's id and file name (specs/backlog-md.md §6.3). Pure.

/** Where a team's tasks go and what a new one starts as, kept with the parsed folder. */
export interface TaskSetup {
	dir: string;
	prefix: string;
	/** `zero_padded_ids`: the fewest digits, 0 for none. */
	padded: number;
	/** `default_status`, as they spell it. */
	status: string;
}

/** The folders whose file names hold ids already taken. */
export const ID_FOLDERS = ['tasks', 'completed', 'archive/tasks', 'drafts'];

/** A prefix an id can be made of. */
export const usablePrefix = (prefix: string) => /^[A-Za-z]{1,10}$/.test(prefix);

/** One more than the highest number with the prefix among file names and ids already seen. */
export function nextTaskNumber(prefix: string, names: string[], ids: string[]): number {
	const numbered = new RegExp(`^${prefix}-([0-9]+)`, 'i');
	let max = 0;
	for (const s of [...names, ...ids]) {
		const n = Number(s.match(numbered)?.[1] ?? 0);
		if (Number.isSafeInteger(n) && n > max) max = n;
	}
	return max + 1;
}

export const newTaskId = (setup: TaskSetup, n: number) =>
	`${setup.prefix.toUpperCase()}-${String(n).padStart(setup.padded, '0')}`;

/** A file name has 255 bytes at most, the id and `.md` among them. */
const MOST_NAME_BYTES = 200;

/** The title as Backlog.md's `sanitizeFilename` makes it, cut to fit a file name. */
function fileTitle(title: string): string {
	const clean = title
		.replace(/[<>:"/\\|?*]/g, '-')
		.replace(/['(),!@#$%^&+=[\]{};]/g, '')
		.replace(/\s+/g, '-')
		.replace(/-+/g, '-')
		.replace(/^-|-$/g, '');
	let out = '';
	let bytes = 0;
	for (const c of clean) {
		bytes += new TextEncoder().encode(c).length;
		if (bytes > MOST_NAME_BYTES) break;
		out += c;
	}
	return out || 'untitled';
}

export const newTaskPath = (setup: TaskSetup, id: string, title: string) =>
	`${setup.dir}/tasks/${id.toLowerCase()} - ${fileTitle(title)}.md`;

/** Where Backlog.md's archive moves a task's file: a done one to `completed/` (§6.4). */
export const removedPath = (path: string, done: boolean) =>
	path.replace(/(^|\/)tasks\/([^/]+)$/, done ? '$1completed/$2' : '$1archive/tasks/$2');
