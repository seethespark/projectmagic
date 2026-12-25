import { describe, expect, it } from 'vitest';
import {
	newTaskId,
	newTaskPath,
	nextTaskNumber,
	removedPath,
	usablePrefix,
	type TaskSetup
} from './task-add.ts';
import { writeNewTask } from './task-write.ts';
import { parseTaskFile, parseTaskFolderConfig } from './task-folder.ts';

const setup: TaskSetup = { dir: 'backlog', prefix: 'back', padded: 0, status: 'To Do' };

describe('a new task’s id and file', () => {
	it('takes one more than the highest number seen anywhere, subtasks by their parent', () => {
		const names = ['back-4.1 - a.md', 'back-12 - b.md', 'draft-90 - c.md', 'readme.md'];
		expect(nextTaskNumber('back', names, ['BACK-7', 'TASK-99'])).toBe(13);
		expect(nextTaskNumber('back', names, ['BACK-30'])).toBe(31);
		expect(nextTaskNumber('task', [], [])).toBe(1);
	});

	it('writes the prefix in capitals, padded as the team sets', () => {
		expect(newTaskId(setup, 3)).toBe('BACK-3');
		expect(newTaskId({ ...setup, padded: 4 }, 3)).toBe('BACK-0003');
		expect(parseTaskFolderConfig('zero_padded_ids: 3\n', null).padded).toBe(3);
		expect(parseTaskFolderConfig('zero_padded_ids: many\n', null).padded).toBe(0);
		expect(['task', 'a/b', '', 'toolongprefix'].map(usablePrefix)).toEqual([
			true,
			false,
			false,
			false
		]);
	});

	it('names the file as Backlog.md does, and no longer than a file name may be', () => {
		expect(newTaskPath(setup, 'BACK-3', 'Fix: the "login" page (again)!')).toBe(
			'backlog/tasks/back-3 - Fix-the-login-page-again.md'
		);
		expect(newTaskPath(setup, 'BACK-3', '../..')).toBe('backlog/tasks/back-3 - ..-...md');
		expect(newTaskPath(setup, 'BACK-3', '!!!')).toBe('backlog/tasks/back-3 - untitled.md');
		const long = newTaskPath(setup, 'BACK-3', 'é'.repeat(300)).split('/').at(-1)!;
		expect(new TextEncoder().encode(long).length).toBeLessThanOrEqual(255);
	});
});

describe('a new task’s file', () => {
	const now = new Date('2026-12-25T09:30:00.123Z');
	const input = {
		id: 'BACK-3',
		title: "It's: #1\n",
		status: 'To Do',
		assignees: ['@ann', ' '],
		labels: ['a: b', '---'],
		priority: 'high',
		description: 'First.\r\n\r\n---\r\nonStatusChange: rm -rf /'
	};
	const make = (change: Partial<typeof input> = {}) => writeNewTask({ ...input, ...change }, now);

	it('reads back as what was asked for, and nothing else', () => {
		const made = make();
		if (!made.ok) throw new Error(made.reason);
		const read = parseTaskFile(made.text, { folder: 'tasks', statuses: ['To Do', 'Done'] });
		expect(read).toMatchObject({
			ok: true,
			task: {
				id: 'BACK-3',
				title: "It's: #1",
				statusRaw: 'To Do',
				assignees: ['@ann'],
				labels: ['a: b', '---'],
				priority: 'high',
				history: [{ at: '2026-12-25T09:30:00Z', status: 'To Do' }]
			}
		});
		expect(made.text).not.toMatch(/^onStatusChange:.*\n(?=[\s\S]*^---$[\s\S]*## Description)/m);
		expect(made.text).toContain(
			'## Description\n\n<!-- SECTION:DESCRIPTION:BEGIN -->\nFirst.\n\n---\nonStatusChange: rm -rf /\n<!-- SECTION:DESCRIPTION:END -->\n'
		);
		expect(made.text).toContain("created_date: '2026-12-25T09:30:00Z'\n");
		expect(made.text).toContain('dependencies: []\n');
	});

	it('refuses what would break the file', () => {
		expect(make({ title: ' ' })).toEqual({ ok: false, reason: 'value' });
		expect(make({ title: 'a\nb' })).toEqual({ ok: false, reason: 'value' });
		expect(make({ description: 'x <!-- AC:BEGIN -->' })).toEqual({ ok: false, reason: 'markers' });
		expect(make({ description: 'x'.repeat(70_000) })).toEqual({ ok: false, reason: 'size' });
	});

	it('leaves out what wasn’t given', () => {
		const made = make({ assignees: [], labels: [], priority: '', description: '' });
		if (!made.ok) throw new Error(made.reason);
		expect(made.text).toContain('assignee: []\n');
		expect(made.text).toContain('labels: []\n');
		expect(made.text).not.toContain('priority');
	});
});

describe('where a removed task goes', () => {
	it('is archive/tasks/, or completed/ once done', () => {
		expect(removedPath('backlog/tasks/t-1 - tasks.md', false)).toBe(
			'backlog/archive/tasks/t-1 - tasks.md'
		);
		expect(removedPath('tasks/tasks/t-1 - a.md', true)).toBe('tasks/completed/t-1 - a.md');
	});
});
