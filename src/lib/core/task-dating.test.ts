import { describe, expect, it } from 'vitest';
import { planFinished, renamedTasks, type TaskSync } from './task-dating.ts';

const date = { at: '2026-01-02T00:00:00.000Z', approximate: true };
const commit = { oid: 'c1', at: '2026-03-04T05:06:07.000Z', prNumber: 7, madeDone: true };
const sync = (over: Partial<TaskSync>): TaskSync => ({
	stored: [],
	read: [],
	complete: true,
	seenOpen: new Set(),
	commits: new Map(),
	...over
});
const done = { id: 'T-1', done: true, fileDate: date };
const was = { id: 'T-1', finishedAt: '2026-01-01T00:00:00.000Z' };
const fromFile = {
	id: 'T-1',
	finishedAt: date.at,
	approximate: true,
	commitOid: null,
	prNumber: null
};
const fromCommit = {
	id: 'T-1',
	finishedAt: commit.at,
	approximate: false,
	commitOid: 'c1',
	prNumber: 7
};

describe('planFinished', () => {
	it('dates a task first seen done from its file', () => {
		expect(planFinished(sync({ read: [done] }))).toEqual({ add: [fromFile], remove: [] });
	});

	it('keeps a task with no date', () => {
		expect(planFinished(sync({ read: [{ ...done, fileDate: null }] })).add).toEqual([
			{ ...fromFile, finishedAt: null, approximate: false }
		]);
	});

	it('dates it from a commit that made it done', () => {
		const commits = new Map([['T-1', commit]]);
		expect(planFinished(sync({ read: [done], commits })).add).toEqual([fromCommit]);
	});

	it('dates it from a commit that changed it, where an earlier sync read it as not done', () => {
		const commits = new Map([['T-1', { ...commit, madeDone: false }]]);
		const seenOpen = new Set(['T-1']);
		expect(planFinished(sync({ read: [done], commits, seenOpen })).add).toEqual([fromCommit]);
	});

	it('does not take a commit that only edited a task finished before', () => {
		const commits = new Map([['T-1', { ...commit, madeDone: false }]]);
		expect(planFinished(sync({ read: [done], commits })).add).toEqual([fromFile]);
	});

	it('replaces a stored date when a commit made the task done again', () => {
		const commits = new Map([['T-1', commit]]);
		expect(planFinished(sync({ stored: [was], read: [done], commits }))).toEqual({
			add: [fromCommit],
			remove: ['T-1']
		});
	});

	it('replaces a stored date when the file records a later finish', () => {
		const fileDate = { at: '2026-02-02T00:00:00.000Z', approximate: false };
		const read = [{ ...done, fileDate }];
		expect(planFinished(sync({ stored: [was], read })).add[0].finishedAt).toBe(fileDate.at);
	});

	it('leaves a stored date where it is', () => {
		const commits = new Map([['T-1', { ...commit, madeDone: false }]]);
		expect(planFinished(sync({ stored: [was], read: [done], commits }))).toEqual({
			add: [],
			remove: []
		});
	});

	it('forgets a task that was read and is not done', () => {
		const read = [{ id: 'T-1', done: false, fileDate: null }];
		expect(planFinished(sync({ stored: [was], read, complete: false })).remove).toEqual(['T-1']);
	});

	it('forgets a task whose file has gone, when everything was read', () => {
		expect(planFinished(sync({ stored: [was] })).remove).toEqual(['T-1']);
	});

	it('forgets nothing it did not reach when the read was cut short', () => {
		expect(planFinished(sync({ stored: [was], complete: false })).remove).toEqual([]);
	});

	it('adds a task once when two files share an id', () => {
		expect(planFinished(sync({ read: [done, done] })).add).toHaveLength(1);
	});
});

describe('renamedTasks', () => {
	it('pairs an id that has gone with the one of the same number under another prefix', () => {
		expect(
			renamedTasks(['TASK-1', 'TASK-2.1', 'TASK-3'], ['BACK-1', 'BACK-2.1', 'TASK-3'])
		).toEqual(
			new Map([
				['TASK-1', 'BACK-1'],
				['TASK-2.1', 'BACK-2.1']
			])
		);
	});

	it('guesses nothing when the number is shared, or the old id is still there', () => {
		expect(renamedTasks(['TASK-1', 'BUG-1'], ['BACK-1'])).toEqual(new Map());
		expect(renamedTasks(['TASK-1'], ['TASK-1', 'BACK-1'])).toEqual(new Map());
		expect(renamedTasks(['TASK-1'], ['BACK-1', 'NEW-1'])).toEqual(new Map());
	});
});
