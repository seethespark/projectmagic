import { describe, expect, it } from 'vitest';
import { parseBacklog } from './backlog.ts';
import { branchState, markFor, switchable } from './branch-view.ts';
import { parseConfig } from './config.ts';
import { assembleState, type RefInput, type StateInput, type StoredBacklog } from './state.ts';

const stored = (md: string): StoredBacklog => {
	const b = parseBacklog(md);
	// `start` and `end` are character offsets, as core/blob.ts cuts them.
	return { ...b, items: b.items.map((i) => ({ ...i, source: md.slice(i.start, i.end) })) };
};
const item = (id: string, status: string, text = 'Words.') =>
	`### ${id} Title of ${id}\n**Status:** ${status}\n\n${text}\n\n`;
const ref = (name: string, md: string, more: Partial<RefInput> = {}): RefInput => ({
	name,
	headOid: name,
	committedAt: '2026-12-22T00:00:00Z',
	ahead: name === 'main' ? 0 : 2,
	behind: 1,
	active: true,
	message: '',
	prs: [],
	backlog: stored(md),
	plan: null,
	...more
});
const input: StateInput = {
	owner: 'acme',
	repo: 'orchard',
	config: parseConfig(null, { name: 'orchard', defaultBranch: 'main' }).config,
	configWarnings: [],
	refs: [
		ref('main', item('A1', 'todo') + item('A2', 'todo') + item('A5', 'todo')),
		ref(
			'feat/a1-thing',
			item('A1', 'in progress') +
				item('A2', 'todo') +
				item('A3', 'todo') +
				item('A4', 'todo') +
				item('A5', 'todo', 'Other words.'),
			{
				prs: [
					{
						number: 7,
						title: 'A1',
						body: 'Backlog: A1',
						state: 'OPEN',
						isDraft: false,
						url: 'https://github.com/acme/orchard/pull/7',
						baseRefName: 'main',
						headRefName: 'feat/a1-thing',
						createdAt: '2026-12-22T00:00:00Z',
						mergedAt: null
					}
				]
			}
		),
		ref('old', item('A1', 'todo'), { active: false }),
		ref('projectmagic', item('A1', 'todo'))
	],
	done: [
		{
			itemId: 'A4',
			title: 'Shipped',
			lastBody: item('A4', 'todo'),
			removedOid: 'x',
			removedAt: '2026-12-20T00:00:00Z',
			prNumber: 1
		}
	],
	lastSyncAt: null,
	lastError: null,
	now: Date.parse('2026-12-23T00:00:00Z')
};
const main = assembleState(input);
const on = branchState(input, 'feat/a1-thing');

describe('a branch as its files have it (PM37)', () => {
	it('offers active work only', () => {
		expect(switchable(main)).toEqual(['feat/a1-thing']);
	});
	it('takes each status from the branch’s own files, not its pull request', () => {
		expect(main.items[0].status).toBe('in review');
		expect(on.items.map((i) => [i.id, i.status])).toEqual([
			['A1', 'in progress'],
			['A2', 'todo'],
			['A3', 'todo'],
			['A4', 'todo'],
			['A5', 'todo']
		]);
	});
	it('marks what is not the same as main, what main lacks and what has shipped since', () => {
		expect(on.items.map((i) => markFor(main, i))).toEqual([
			'differs',
			null,
			'new',
			'shipped',
			'differs'
		]);
	});
});
