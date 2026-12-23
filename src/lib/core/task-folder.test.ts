import { describe, expect, it } from 'vitest';
import {
	finishedDate,
	parseTaskFile,
	parseTaskFolderConfig,
	type TaskFile
} from './task-folder.ts';

const file = (front: string, body = '## Description\n\nDo it.\n') =>
	`---\n${front}\n---\n\n${body}`;
const statuses = ['To Do', 'In Progress', 'Done'];
const read = (front: string, folder: 'tasks' | 'completed' = 'tasks', s = statuses): TaskFile => {
	const r = parseTaskFile(file(front), { folder, statuses: s });
	if (!r.ok) throw new Error(r.reason);
	return r.task;
};
const base = 'id: TASK-12\ntitle: Fix search\nstatus: To Do';

describe('parseTaskFolderConfig', () => {
	it('uses Backlog.md’s defaults when there is no config', () => {
		expect(parseTaskFolderConfig(null, null)).toEqual({
			directories: ['backlog', '.backlog'],
			statuses,
			defaultStatus: 'To Do',
			prefix: 'task'
		});
	});

	it('reads the statuses and prefix from the folder’s config', () => {
		const c = parseTaskFolderConfig(
			null,
			'task_prefix: "back"\nstatuses: ["Todo", "Doing", "Shipped"]\ndefault_status: "Todo"'
		);
		expect(c).toMatchObject({
			statuses: ['Todo', 'Doing', 'Shipped'],
			defaultStatus: 'Todo',
			prefix: 'back'
		});
	});

	it('takes the folder the root config names', () => {
		const c = parseTaskFolderConfig('backlog_directory: "planning/tasks/"\nproject_name: x', null);
		expect(c.directories).toEqual(['planning/tasks']);
	});

	it('ignores a folder outside the repository', () => {
		for (const d of ['../x', '/etc', 'a/../../b'])
			expect(parseTaskFolderConfig(`backlog_directory: "${d}"`, null).directories).toEqual([
				'backlog',
				'.backlog'
			]);
	});

	it('falls back to the defaults for a config it cannot read', () => {
		expect(parseTaskFolderConfig('{{', 'statuses: 3').statuses).toEqual(statuses);
	});
});

describe('parseTaskFile', () => {
	it('reads the id, title and text', () => {
		expect(read(base)).toMatchObject({
			id: 'TASK-12',
			title: 'Fix search',
			body: '## Description\n\nDo it.',
			status: 'todo',
			done: false,
			for: null,
			waitsOn: []
		});
	});

	it('keeps a dotted id as written', () => {
		expect(read('id: back-834.3\ntitle: x').id).toBe('back-834.3');
	});

	it.each([
		['To Do', 'todo'],
		['to do', 'todo'],
		['"In Progress"', 'in progress'],
		['Blocked', 'blocked'],
		['In Review', 'in review'],
		['"Won\'t Do"', null]
	])('maps the status %s', (written, status) => {
		expect(read(`id: TASK-1\ntitle: x\nstatus: ${written}`).status).toBe(status);
	});

	it('takes the last status in the team’s list as done', () => {
		const t = read('id: TASK-1\ntitle: x\nstatus: shipped', 'tasks', ['Todo', 'Shipped']);
		expect(t).toMatchObject({ status: 'done', done: true, statusRaw: 'shipped' });
	});

	it('takes a file in completed/ as done, whatever it says', () => {
		expect(read(base, 'completed')).toMatchObject({ status: 'done', done: true });
	});

	it('reads dependencies, priority, labels and the parent', () => {
		const t = read(
			`${base}\ndependencies:\n  - TASK-1\n  - TASK-2.1\npriority: high\nlabels: [cli, web]\nparent_task_id: TASK-3`
		);
		expect(t).toMatchObject({
			waitsOn: ['TASK-1', 'TASK-2.1'],
			priority: 'high',
			labels: ['cli', 'web'],
			parent: 'TASK-3'
		});
	});

	it.each([
		["['@claude']", 'agent.claude'],
		["['@Codex']", 'agent.openai'],
		["['@gpt-5.5-xhigh']", 'agent.openai'],
		["['@MrLesk']", 'person.mrlesk'],
		["['@claude', '@alex-agent']", 'person.alex-agent'],
		["['@jo.smith']", 'person.jo-smith'],
		['[]', null]
	])('says who %s is for', (assignee, expected) => {
		expect(read(`${base}\nassignee: ${assignee}`).for).toBe(expected);
	});

	it('keeps every assignee', () => {
		expect(read(`${base}\nassignee: ['@claude', '@jo']`).assignees).toEqual(['@claude', '@jo']);
	});

	it.each([
		['no front matter', 'just text'],
		['front matter that is not YAML', file('a: [')],
		['no id', file('title: x')],
		['an id in another form', file('id: nonsense\ntitle: x')],
		['no title', file('id: TASK-1')],
		['more than 64 KB', file(base, 'x'.repeat(65 * 1024))]
	])('refuses a file with %s', (_, text) => {
		expect(parseTaskFile(text, { folder: 'tasks', statuses })).toMatchObject({ ok: false });
	});

	it('refuses YAML that expands aliases without end', () => {
		const bomb = [
			'a: &a [x,x,x,x,x,x,x,x,x]',
			'b: &b [*a,*a,*a,*a,*a,*a,*a,*a,*a]',
			'c: &c [*b,*b,*b,*b,*b,*b,*b,*b,*b]',
			'd: [*c,*c,*c,*c,*c,*c,*c,*c,*c]',
			base
		].join('\n');
		expect(parseTaskFile(file(bomb), { folder: 'tasks', statuses })).toMatchObject({ ok: false });
	});
});

describe('finishedDate', () => {
	const done = (extra: string) =>
		finishedDate(read(`id: T-1\ntitle: x\nstatus: Done\n${extra}`), statuses);
	const at = (time: string, status: string) => `  - at: '${time}'\n    status: ${status}\n`;

	it('takes the start of the latest run of done in the history', () => {
		const history =
			'workflow_history:\n' +
			at('2026-01-01T09:00:00Z', 'Done') +
			at('2026-01-02T09:00:00Z', 'In Progress') +
			at('2026-01-03T09:00:00Z', 'Done') +
			at('2026-01-04T09:00:00Z', 'Done');
		expect(done(history)).toEqual({ at: '2026-01-03T09:00:00.000Z', approximate: false });
	});

	it('then takes completed_date', () => {
		expect(done("completed_date: '2026-02-03'\nupdated_date: '2026-05-01'")).toEqual({
			at: '2026-02-03T00:00:00.000Z',
			approximate: false
		});
	});

	it('then takes updated_date, as approximate', () => {
		expect(done("updated_date: '2026-05-01 14:30'")).toEqual({
			at: '2026-05-01T14:30:00.000Z',
			approximate: true
		});
	});

	it('has none for a task with no date it can read', () => {
		expect(done('updated_date: soon')).toBeNull();
	});

	it('has none for a task that is not done', () => {
		expect(finishedDate(read(`${base}\nupdated_date: '2026-05-01'`), statuses)).toBeNull();
	});
});
