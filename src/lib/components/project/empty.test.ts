// What a project with no items shows (PM79).
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'svelte/server';
import { backlogTemplate, firstItemPrompt, isStarterPreamble } from '#lib/core/scaffold.ts';

const project = vi.hoisted(() => ({
	base: '/p/shop',
	name: 'shop',
	canEdit: true,
	hasBacklog: true,
	counts: { items: 0, done: 0 }
}));
vi.mock('$app/state', () => ({
	page: { data: { project }, params: { repo: 'shop' }, url: new URL('http://x/p/shop') }
}));
vi.mock('$app/navigation', () => ({ goto: vi.fn(), invalidateAll: vi.fn() }));

import Board from './Board.svelte';
import List from './List.svelte';

const note = (title: string) => ({ kind: 'note' as const, start: 1, title, html: '' });
const list = (over = {}) =>
	({
		preambleHtml: null,
		top: [],
		sections: [],
		assignees: [],
		epics: [],
		types: [],
		doneCount: 0,
		jobs: [],
		health: {
			warnings: [],
			disagreements: [],
			dangling: [],
			unknownTasks: [],
			configWarnings: [],
			assignees: [],
			changes: [],
			epics: [],
			notes: []
		},
		...over
	}) as never;
const board = (shipped: unknown[] = []) =>
	({ columns: ['todo', 'done'], assignees: [], epics: [], types: [], lanes: [], shipped }) as never;

beforeEach(() => {
	project.canEdit = true;
	project.counts = { items: 0, done: 0 };
});

describe('a project with no items', () => {
	it('offers the first item on the List, with no filters or drag hint', () => {
		const { body } = render(List, { props: { data: list() } });
		expect(body).toContain('Add the first item');
		expect(body).toContain('href="/p/shop/new"');
		expect(body).not.toContain('Drag a row');
		expect(body).not.toContain('Show done');
	});

	it('shows headings that have no id, and says why they are not items', () => {
		const data = list({ sections: [{ title: 'Soon', introHtml: null, entries: [note('Hours')] }] });
		(data as { health: { notes: string[] } }).health.notes = ['Hours'];
		const { body } = render(List, { props: { data } });
		expect(body).toContain('1 heading without an id');
		expect(body).toContain('Soon');
		expect(body).toContain('Hours');
	});

	it('offers nothing to add to someone who can only look', () => {
		project.canEdit = false;
		const { body } = render(List, { props: { data: list() } });
		expect(body).toContain('No items yet');
		expect(body).not.toContain('/new');
	});

	it('replaces the Board’s columns, unless something has shipped', () => {
		expect(render(Board, { props: { data: board() } }).body).not.toContain('class="board');
		project.counts.done = 1;
		const { body } = render(Board, {
			props: { data: board([{ id: 'SH1', title: 'Cart', at: '2026-12-01T00:00:00Z' }]) }
		});
		expect(body).toContain('Nothing left in the backlog');
		expect(body).toContain('SH1');
	});
});

describe('the starter text', () => {
	it('is told from a preamble someone wrote', () => {
		expect(isStarterPreamble(backlogTemplate('SH'))).toBe(true);
		expect(isStarterPreamble('Things for the shop.')).toBe(false);
		// Kept, with a description of the project added under it.
		expect(isStarterPreamble(`${backlogTemplate('SH')}\nThings for the shop.\n`)).toBe(false);
	});
	it('ends the agent’s text with the address, so nothing sticks to it when copied', () => {
		expect(firstItemPrompt()).toMatch(/conventions\.md$/);
	});
});
