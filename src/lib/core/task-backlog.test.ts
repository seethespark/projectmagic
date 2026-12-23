import { describe, expect, it } from 'vitest';
import { taskBacklog } from './task-backlog.ts';
import { parseTaskFile, type TaskFile } from './task-folder.ts';

const task = (front: string, folder: 'tasks' | 'completed' = 'tasks'): TaskFile => {
	const r = parseTaskFile(`---\n${front}\n---\n\nThe text.\n`, {
		folder,
		statuses: ['To Do', 'In Progress', 'Done']
	});
	if (!r.ok) throw new Error(r.reason);
	return r.task;
};

describe('taskBacklog', () => {
	it('makes an item with a meta line from a task', () => {
		const [item] = taskBacklog([
			task(
				'id: TASK-2\ntitle: Search\nstatus: In Progress\nassignee: ["@jo"]\npriority: high\nlabels: [cli, web]'
			)
		]).items;
		expect(item).toMatchObject({
			id: 'TASK-2',
			title: 'Search',
			body: 'The text.',
			section: null,
			meta: { status: 'in progress', for: 'person.jo' }
		});
		expect(item.meta!.entries.map((e) => [e.key, e.value])).toEqual([
			['Status', 'in progress'],
			['For', 'person.jo'],
			['Priority', 'high'],
			['Labels', 'cli, web']
		]);
	});

	it('states no status it does not know, and keeps who it is for', () => {
		const [item] = taskBacklog([task('id: T-1\ntitle: x\nstatus: Parked\nassignee: "@jo"')]).items;
		expect(item.meta).toMatchObject({ status: null, statusRaw: 'Parked', for: 'person.jo' });
	});

	it('does not read a status of theirs as one of ours', () => {
		// Neither is the folder's last status, so `parseTaskFile` gives no status for them.
		for (const statusRaw of ['Done', 'Built']) {
			const t = { ...task('id: T-1\ntitle: x\nstatus: To Do'), status: null, statusRaw };
			const [item] = taskBacklog([t]).items;
			expect(item.meta).toMatchObject({ status: null, statusRaw });
		}
	});

	it('waits on the dependencies that are not done, matching an old prefix by its number', () => {
		const items = taskBacklog([
			task('id: BACK-1\ntitle: a\nstatus: To Do'),
			task('id: BACK-2\ntitle: b', 'completed'),
			task('id: BACK-3\ntitle: c\ndependencies: [task-1, BACK-2, TASK-9]')
		]).items;
		expect(items[2].meta!.waiting).toBe('BACK-1, TASK-9');
	});

	it('keeps the first of two tasks with one id, and says so', () => {
		const b = taskBacklog([task('id: T-1\ntitle: a'), task('id: t-1\ntitle: b')]);
		expect(b.items.map((i) => i.title)).toEqual(['a']);
		expect(b.warnings.map((w) => w.kind)).toEqual(['task-folder']);
	});
});
