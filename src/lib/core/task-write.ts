// Rewrites one Backlog.md task file (specs/backlog-md.md §6.2). Only the lines of what changed are
// replaced, and the result is read back and compared, key by key, with what was meant. That check
// matters most for `onStatusChange`, which Backlog.md runs as a shell command. Pure.
import { parse, parseDocument, isMap, isScalar } from 'yaml';
import { BARE_NAME, FRONT_MATTER, MAX_TASK_BYTES, MAX_YAML_BYTES } from './task-folder.ts';

export interface TaskChange {
	title?: string;
	/** One of the team's statuses, as they spell it. */
	status?: string;
	assignees?: string[];
	/** null removes it. */
	priority?: string | null;
	labels?: string[];
	/** The markdown under the YAML. */
	body?: string;
	comment?: { author: string; text: string };
}

export type TaskWrite =
	| { ok: true; text: string }
	| {
			ok: false;
			reason:
				| 'size'
				| 'front-matter'
				| 'yaml'
				| 'repeated-key'
				| 'value'
				| 'markers'
				| 'comment'
				| 'old-comments'
				| 'line-endings'
				| 'open-criteria'
				| 'check';
	  };

type Refusal = Extract<TaskWrite, { ok: false }>['reason'];
class Refused extends Error {
	constructor(readonly reason: Refusal) {
		super(reason);
	}
}
const refuse = (reason: Refusal): never => {
	throw new Refused(reason);
};

/** Characters that one YAML reader or another takes as a line break, or that don't belong. */
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\ufeff]/;
const RESERVED = /^(null|true|false|yes|no|on|off|y|n)$/i;
const size = (s: string) => new TextEncoder().encode(s).length;

/** A value on one line that can only be read as this string. */
function scalar(s: string): string {
	if (CONTROL.test(s)) refuse('value');
	const plain = /^[A-Za-z]([A-Za-z0-9 _-]*[A-Za-z0-9_-])?$/.test(s) && !RESERVED.test(s);
	return plain ? s : `'${s.replaceAll("'", "''")}'`;
}

/** A top-level key and the lines that belong to it. */
interface Entry {
	key: string;
	lines: string[];
}

/** The YAML by top-level key. Lines before the first key, and comments between keys, stay put. */
function entries(yaml: string): Entry[] {
	const out: Entry[] = [{ key: '', lines: [] }];
	for (const line of yaml.split('\n')) {
		const key = line.match(/^([A-Za-z0-9_]+):(?:[ \t\r]|$)/)?.[1];
		const belongs = /^([ \t]+\S|-([ \t\r]|$))/.test(line);
		if (key) out.push({ key, lines: [line] });
		else if (belongs || out.length === 1) out[out.length - 1].lines.push(line);
		else out.push({ key: '', lines: [line] });
	}
	return out;
}

type Mapping = Record<string, unknown>;

/** The whole mapping, every key of it, as strings. */
function mapping(yaml: string): Mapping {
	const readable = yaml.replace(BARE_NAME, "$1'$2'$3");
	const doc = parseDocument(readable, { schema: 'failsafe', uniqueKeys: false, logLevel: 'error' });
	if (doc.errors.length || !isMap(doc.contents) || doc.contents.flow) refuse('yaml');
	const keys = (doc.contents as { items: { key: unknown }[] }).items.map((i) =>
		String(isScalar(i.key) ? i.key.value : i.key)
	);
	if (new Set(keys).size !== keys.length) refuse('repeated-key');
	try {
		return parse(readable, {
			schema: 'failsafe',
			uniqueKeys: false,
			maxAliasCount: 100,
			logLevel: 'error'
		}) as Mapping;
	} catch {
		return refuse('yaml');
	}
}

/** A text that is the same for equal values, whatever the order of their keys. */
const canonical = (v: unknown): string =>
	JSON.stringify(v, (_, x: unknown) =>
		x && typeof x === 'object' && !Array.isArray(x)
			? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1)))
			: x
	);

const list = (v: unknown): string[] =>
	(Array.isArray(v) ? v : v ? [v] : []).map(String).filter(Boolean);

// Only the names Backlog.md uses: any other HTML comment is the writer's own.
const MARKER = /<!--\s*((?:SECTION:[A-Z0-9_]+|AC|DOD|COMMENTS?):(?:BEGIN|END))\s*-->/gi;
const MARKER_LINE = new RegExp(`^${MARKER.source}$`, 'i');
const markers = (body: string) => [...body.matchAll(MARKER)].map((m) => m[1].toUpperCase()).join();

/** Whether acceptance criteria or Definition of Done items are unchecked. */
export const hasOpenCriteria = (body: string): boolean =>
	[...body.matchAll(/<!--\s*(AC|DOD):BEGIN\s*-->([\s\S]*?)<!--\s*\1:END\s*-->/g)].some((m) =>
		/^\s*[-*] \[ \]/m.test(m[2])
	);

/**
 * The lines, with those of fenced code blocks blanked, so no heading in one is taken for structure.
 * A section marker on its own line ends a fence left open, as a marked section owns its text.
 */
function unfenced(lines: string[]): string[] {
	let fence = '';
	return lines.map((line) => {
		if (MARKER_LINE.test(line.trim())) {
			fence = '';
			return line;
		}
		const mark = line.match(/^\s*(`{3,}|~{3,})/)?.[1];
		if (!fence) {
			fence = mark ?? '';
			return mark ? '' : line;
		}
		if (mark && mark.startsWith(fence) && line.trim() === mark) fence = '';
		return '';
	});
}

/** Where a section ends: after its closing marker if it has one, or else before the next heading. */
function sectionEnd(lines: string[], title: string): number | null {
	const start = lines.findIndex((l) => l.trim().toLowerCase() === `## ${title}`.toLowerCase());
	if (start < 0) return null;
	const first = lines.findIndex((l, i) => i > start && l.trim() !== '');
	const marker = lines[first]?.match(/^<!--\s*([A-Z0-9_:]+):BEGIN\s*-->$/)?.[1];
	if (marker) {
		const end = lines.findIndex((l, i) => i > first && l.trim() === `<!-- ${marker}:END -->`);
		if (end >= 0) return end + 1;
	}
	const next = lines.findIndex((l, i) => i > start && l.startsWith('## '));
	return next < 0 ? lines.length : next;
}

/** The body with a comment added, where Backlog.md keeps comments. */
function commented(body: string, comment: { author: string; text: string }, at: string): string {
	const text = comment.text.replace(/\r\n?/g, '\n').trim();
	const author = comment.author.replace(/\s+/g, ' ').trim();
	for (const value of [text, author])
		if (/<!--\s*COMMENTS?:/i.test(value) || /^\s*---\s*$/m.test(value)) refuse('comment');
	// eslint-disable-next-line no-control-regex
	if (!text || !author || CONTROL.test(author) || /[\u0000-\u0008\u000b-\u001f\u007f]/.test(text))
		refuse('comment');
	const block = [`author: ${author}`, `created: ${at}`, '', '---', '', text, '', '---'];
	const lines = body ? body.split('\n') : [];
	const seen = unfenced(lines);
	const end = seen.map((l) => l.trim()).lastIndexOf('<!-- COMMENTS:END -->');
	if (end >= 0) {
		const start = seen.map((l) => l.trim()).lastIndexOf('<!-- COMMENTS:BEGIN -->', end);
		// Where a section holds the older blocks, Backlog.md reads only those.
		if (lines.slice(start + 1, end).some((l) => l.includes('<!-- COMMENT:BEGIN -->')))
			refuse('old-comments');
		lines.splice(end, 0, '', ...block);
		return lines.join('\n');
	}
	const after = (title: string) => sectionEnd(seen, title);
	const summary = seen.findIndex((l) => l.trim().toLowerCase() === '## final summary');
	const point =
		after('Implementation Notes') ??
		after('Implementation Plan') ??
		(summary >= 0 ? summary : null) ??
		after('Definition of Done') ??
		after('Acceptance Criteria') ??
		after('Description') ??
		lines.length;
	const head = lines.slice(0, point).join('\n').trimEnd();
	const tail = lines.slice(point).join('\n').trim();
	const section = ['## Comments', '', '<!-- COMMENTS:BEGIN -->', ...block, '<!-- COMMENTS:END -->'];
	return [head, section.join('\n'), tail].filter(Boolean).join('\n\n');
}

function rewrite(
	source: string,
	change: TaskChange,
	ctx: { statuses: string[]; now: Date; allowOpen: boolean }
): string {
	if (size(source) > MAX_TASK_BYTES) refuse('size');
	const bom = source.startsWith('\ufeff') ? '\ufeff' : '';
	const eol = source.includes('\r\n') ? '\r\n' : '\n';
	if (eol === '\r\n' && /(^|[^\r])\n/.test(source)) refuse('line-endings');
	const text = source.slice(bom.length).replaceAll('\r\n', '\n');
	const front = text.match(FRONT_MATTER) ?? refuse('front-matter');
	const yaml = front[1];
	if (size(yaml) > MAX_YAML_BYTES) refuse('size');
	const before = mapping(yaml);
	const oldBody = text.slice(front[0].length).trim();

	const parts = entries(yaml);
	const expected: Mapping = { ...before };
	const set = (key: string, value: unknown, lines: string[] | null) => {
		if (value === undefined) delete expected[key];
		else expected[key] = value;
		const at = parts.findIndex((p) => p.key === key);
		if (at < 0 && lines) parts.push({ key, lines });
		else if (at >= 0 && lines) parts[at] = { key, lines };
		else if (at >= 0) parts.splice(at, 1);
	};
	const setText = (key: string, value: string) => set(key, value, [`${key}: ${scalar(value)}`]);
	const setList = (key: string, values: string[]) =>
		set(
			key,
			values,
			values.length ? [`${key}:`, ...values.map((v) => `  - ${scalar(v)}`)] : [`${key}: []`]
		);

	const stamped: string[] = [];
	const second = ctx.now.toISOString().slice(0, 19) + 'Z';

	if (change.title !== undefined && change.title.trim() !== String(before.title ?? '').trim()) {
		if (!change.title.trim()) refuse('value');
		setText('title', change.title.trim());
		stamped.push('content');
	}
	const oldStatus = String(before.status ?? '');
	const moved = change.status !== undefined && change.status !== oldStatus;
	if (moved) {
		const status = change.status!;
		if (!ctx.statuses.includes(status)) refuse('value');
		setText('status', status);
		stamped.push('status');

		const history = before.workflow_history || [];
		if (!Array.isArray(history)) refuse('yaml');
		const entry = { at: second, ...(oldStatus ? { from: oldStatus } : {}), status };
		const old = parts.find((p) => p.key === 'workflow_history');
		// A key written some other way, quoted say, has no lines to add to.
		const kept = [
			...((history as unknown[]).length ? (old?.lines ?? refuse('yaml')) : ['workflow_history:'])
		];
		const indent =
			kept.map((l) => l.match(/^([ \t]*)- /)?.[1]).find((i) => i !== undefined) ?? '  ';
		while (kept[kept.length - 1]?.trim() === '') kept.pop();
		set(
			'workflow_history',
			[...(history as unknown[]), entry],
			[
				...kept,
				`${indent}- at: ${scalar(second)}`,
				...(oldStatus ? [`${indent}  from: ${scalar(oldStatus)}`] : []),
				`${indent}  status: ${scalar(status)}`
			]
		);
	}
	for (const [key, values] of [
		['assignee', change.assignees],
		['labels', change.labels]
	] as const) {
		const next = values?.map((v) => v.trim()).filter(Boolean);
		if (next && canonical(next) !== canonical(list(before[key]))) {
			setList(key, next);
			stamped.push(key);
		}
	}
	if (change.priority !== undefined) {
		const next = change.priority?.trim() || null;
		if (next !== (String(before.priority ?? '') || null)) {
			if (next) setText('priority', next);
			else set('priority', undefined, null);
		}
	}

	let body = oldBody;
	if (change.body !== undefined) {
		const next = change.body.replace(/\r\n?/g, '\n').trim();
		if (next !== oldBody) {
			if (markers(next) !== markers(oldBody)) refuse('markers');
			body = next;
		}
	}
	// Asked of the text being saved, so ticking the last box and finishing works in one go.
	const last = ctx.statuses[ctx.statuses.length - 1]?.toLowerCase();
	if (
		moved &&
		change.status!.toLowerCase() === last &&
		oldStatus.toLowerCase() !== last &&
		!ctx.allowOpen &&
		hasOpenCriteria(body)
	)
		refuse('open-criteria');
	if (change.comment) body = commented(body, change.comment, second);
	if (body !== oldBody && !stamped.includes('content')) stamped.push('content');

	if (body === oldBody && canonical(expected) === canonical(before)) return source;

	setText('updated_date', second);
	if (stamped.length) {
		const was = (before.field_updated_at || {}) as Mapping;
		if (typeof was !== 'object' || Array.isArray(was)) refuse('yaml');
		const now: Mapping = { ...was };
		for (const field of stamped) {
			const last = Date.parse(String(was[field] ?? '')) || 0;
			const stamp = new Date(Math.max(ctx.now.getTime(), last + 1));
			if (Number.isNaN(stamp.getTime())) refuse('value');
			now[field] = stamp.toISOString();
		}
		set('field_updated_at', now, [
			'field_updated_at:',
			...Object.entries(now).map(([k, v]) => `  ${k}: ${scalar(String(v))}`)
		]);
	}

	const nextYaml = parts.flatMap((p) => p.lines).join('\n');
	const blank = text.slice(front[0].length).match(/^\n*/)![0];
	const under =
		body === oldBody ? text.slice(front[0].length) : `${blank || '\n'}${body}${body ? '\n' : ''}`;
	const out = `---\n${nextYaml}\n---${front[0].endsWith('\n') ? '\n' : ''}${under}`;

	// The check before writing: every key, and the text, exactly as meant.
	const after = out.match(FRONT_MATTER) ?? refuse('check');
	if (canonical(mapping(after[1])) !== canonical(expected)) refuse('check');
	if (out.slice(after[0].length).trim() !== body) refuse('check');
	if (size(out) > MAX_TASK_BYTES || size(after[1]) > MAX_YAML_BYTES) refuse('size');
	return bom + out.replaceAll('\n', eol);
}

export interface NewTask {
	id: string;
	title: string;
	status: string;
	assignees: string[];
	labels: string[];
	priority: string;
	description: string;
}

const yamlList = (key: string, values: string[]) =>
	values.length ? [`${key}:`, ...values.map((v) => `  - ${scalar(v)}`)] : [`${key}: []`];

function created(t: NewTask, now: Date): string {
	const title = t.title.trim() || refuse('value');
	const second = now.toISOString().slice(0, 19) + 'Z';
	const clean = (values: string[]) => values.map((v) => v.trim()).filter(Boolean);
	const [assignee, labels, priority] = [clean(t.assignees), clean(t.labels), t.priority.trim()];
	const description = t.description.replace(/\r\n?/g, '\n').trim();
	if (markers(description)) refuse('markers');
	const expected: Mapping = {
		id: t.id,
		title,
		status: t.status,
		assignee,
		created_date: second,
		updated_date: second,
		labels,
		dependencies: [],
		...(priority ? { priority } : {}),
		workflow_history: [{ at: second, status: t.status }]
	};
	const yaml = [
		`id: ${scalar(t.id)}`,
		`title: ${scalar(title)}`,
		`status: ${scalar(t.status)}`,
		...yamlList('assignee', assignee),
		`created_date: ${scalar(second)}`,
		`updated_date: ${scalar(second)}`,
		...yamlList('labels', labels),
		'dependencies: []',
		...(priority ? [`priority: ${scalar(priority)}`] : []),
		'workflow_history:',
		`  - at: ${scalar(second)}`,
		`    status: ${scalar(t.status)}`
	].join('\n');
	const body = [
		'## Description',
		'',
		'<!-- SECTION:DESCRIPTION:BEGIN -->',
		...(description ? [description] : []),
		'<!-- SECTION:DESCRIPTION:END -->'
	].join('\n');
	const out = `---\n${yaml}\n---\n\n${body}\n`;
	const after = out.match(FRONT_MATTER) ?? refuse('check');
	if (canonical(mapping(after[1])) !== canonical(expected)) refuse('check');
	if (size(out) > MAX_TASK_BYTES || size(after[1]) > MAX_YAML_BYTES) refuse('size');
	return out;
}

/** A new task's file, checked as an edit is: it holds what was asked for and no other key. */
export function writeNewTask(t: NewTask, now: Date): TaskWrite {
	try {
		return { ok: true, text: created(t, now) };
	} catch (e) {
		if (e instanceof Refused) return { ok: false, reason: e.reason };
		throw e;
	}
}

/** The file with the change made, unchanged if nothing differs, or why it can't be. */
export function writeTask(
	source: string,
	change: TaskChange,
	ctx: { statuses: string[]; now: Date; allowOpen: boolean }
): TaskWrite {
	try {
		return { ok: true, text: rewrite(source, change, ctx) };
	} catch (e) {
		if (e instanceof Refused) return { ok: false, reason: e.reason };
		throw e;
	}
}
