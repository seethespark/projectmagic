import { describe, expect, it, vi } from 'vitest';
import { render } from 'svelte/server';

vi.mock('$app/state', () => ({ page: { data: {} } }));
vi.mock('$app/navigation', () => ({ refreshAll: vi.fn() }));

import Overview from '#lib/components/Overview.svelte';
import { firstRead } from '#lib/first-read.ts';
import { demo } from '#lib/server/demo/index.ts';
import { summarise } from '#lib/server/summary.ts';

const card = (repo: string, over: object) => ({
	...summarise(demo().state),
	repo,
	base: `/p/${repo}`,
	canEdit: true,
	canAccept: true,
	delivery: null,
	hasBacklog: false,
	...over
});
const overview = (...cards: ReturnType<typeof card>[]) =>
	render(Overview, { props: { data: { cards, start: null, now: Date.now() } } })
		.body.replace(/<[^>]*>/g, '')
		.replace(/\s+/g, ' ');

describe('repositories with no card (BUG11)', () => {
	it('says one that has never been synced is being read, not that it has no backlog', () => {
		const text = overview(card('shop', { lastSyncAt: null, lastError: null }));
		expect(text).toContain('Reading shop for the first time');
		expect(text).not.toContain('without a backlog');
	});
	it('says when the first read failed', () => {
		const text = overview(card('shop', { lastSyncAt: null, lastError: 'GitHub 500' }));
		expect(text).toContain('Couldn’t be read yet: shop.');
		expect(text).not.toContain('without a backlog');
	});
	it('lists one that was read and has none, even when a later sync failed', () => {
		const text = overview(card('shop', { lastSyncAt: '2026-12-01T00:00:00Z', lastError: 'x' }));
		expect(text).toContain('without a backlog: shop.');
	});
	it('counts a failed one that is being tried again as being read', () => {
		const p = { lastSyncAt: null, lastError: 'GitHub 500' };
		expect(firstRead(p)).toBe('failed');
		expect(firstRead({ ...p, syncing: true })).toBe('reading');
	});
});
