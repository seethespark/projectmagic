import { describe, expect, it } from 'vitest';
import { columnStatus, openedValues, taskChange, taskValues, type TaskInfo } from './task-edit.ts';
import { editablePath, taskBacklog } from './task-backlog.ts';
import { parseTaskFile, parseTaskFolderConfig } from './task-folder.ts';

const info: TaskInfo = {
	path: 'backlog/tasks/task-1 - A.md',
	blob: 'b',
	title: 'A',
	status: 'To Do',
	assignees: ['@a', 'b, c'],
	priority: null,
	labels: [],
	body: 'text'
};

describe('task editing values', () => {
	it('changes nothing for an untouched form, whatever its line endings', () => {
		expect(taskChange(taskValues(info), { ...taskValues(info), body: 'text\r\n' })).toEqual({});
	});

	it('gives only what differs', () => {
		const v = { ...taskValues(info), status: 'Done', labels: 'x\r\n\ny', assignees: 'b, c' };
		expect(taskChange(taskValues(info), v)).toEqual({
			status: 'Done',
			labels: ['x', 'y'],
			assignees: ['b, c']
		});
	});

	it('reads back what a form opened with, and nothing else', () => {
		expect(openedValues(JSON.stringify(taskValues(info)))).toEqual(taskValues(info));
		for (const bad of ['', 'null', '{}', '[1]']) expect(openedValues(bad)).toBeNull();
	});

	it('finds the team’s status for a column', () => {
		const statuses = ['To Do', 'In Progress', 'Shipped'];
		expect(columnStatus('todo', statuses)).toBe('To Do');
		expect(columnStatus('in progress', statuses)).toBe('In Progress');
		expect(columnStatus('done', statuses)).toBe('Shipped');
		expect(columnStatus('blocked', statuses)).toBeNull();
		expect(columnStatus('built', ['Built', 'Done'])).toBeNull();
	});

	it('lists each of a team’s statuses once', () => {
		const config = parseTaskFolderConfig('statuses: [To Do, To Do, Done]\n', null);
		expect(config.statuses).toEqual(['To Do', 'Done']);
	});

	it('offers only live task files', () => {
		expect(editablePath('backlog/tasks/a.md')).toBe(true);
		for (const path of [
			'backlog/completed/a.md',
			'.claude/tasks/a.md',
			'x/.github/tasks/a.md',
			'backlog/tasks/CLAUDE.md',
			'backlog/tasks/../a.md',
			'backlog/tasks/a/b.md'
		])
			expect(editablePath(path)).toBe(false);
	});

	it('keeps a live task’s file with its item', () => {
		const r = parseTaskFile('---\nid: TASK-1\ntitle: A\nstatus: To Do\n---\ntext\n', {
			folder: 'tasks',
			statuses: ['To Do', 'Done']
		});
		if (!r.ok) throw new Error(r.reason);
		const [item] = taskBacklog([{ ...r.task, path: info.path, blob: 'b' }]).items;
		expect(item.task).toMatchObject({ path: info.path, blob: 'b', status: 'To Do', body: 'text' });
		const done = taskBacklog([{ ...r.task, path: 'backlog/completed/a.md', blob: 'b' }]).items[0];
		expect(done.task).toBeUndefined();
	});
});
