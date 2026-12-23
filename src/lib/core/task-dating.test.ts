import { describe, expect, it } from 'vitest';
import { planFinished, type TaskSync } from './task-dating.ts';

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

	it('leaves a stored date where it is', () => {
		const commits = new Map([['T-1', commit]]);
		expect(planFinished(sync({ stored: ['T-1'], read: [done], commits }))).toEqual({
			add: [],
			remove: []
		});
	});

	it('forgets a task that was read and is not done', () => {
		const read = [{ id: 'T-1', done: false, fileDate: null }];
		expect(planFinished(sync({ stored: ['T-1'], read, complete: false })).remove).toEqual(['T-1']);
	});

	it('forgets a task whose file has gone, when everything was read', () => {
		expect(planFinished(sync({ stored: ['T-1'] })).remove).toEqual(['T-1']);
	});

	it('forgets nothing it did not reach when the read was cut short', () => {
		expect(planFinished(sync({ stored: ['T-1'], complete: false })).remove).toEqual([]);
	});

	it('adds a task once when two files share an id', () => {
		expect(planFinished(sync({ read: [done, done] })).add).toHaveLength(1);
	});
});
