import { describe, expect, it, vi } from 'vitest';
import { render } from 'svelte/server';

vi.mock('$app/state', () => ({ page: { data: {} } }));

import ItemRow from './ItemRow.svelte';
import type { Row } from '#lib/server/item-view.ts';

function row(over: Partial<Row>): Row {
	return {
		id: 'PM1',
		star: false,
		titleHtml: 'A title',
		titleText: 'A title',
		job: null,
		size: null,
		assignee: null,
		epic: null,
		type: null,
		inferred: null,
		status: 'todo',
		blocked: false,
		pending: false,
		section: '',
		source: 'the backlog',
		waitingHtml: null,
		noMeta: false,
		bodyHtml: null,
		drift: [],
		...over
	} as Row;
}

describe('ItemRow source line (PM77)', () => {
	it('joins the parts with spaced dots', () => {
		const { body } = render(ItemRow, {
			props: {
				item: row({ source: 'feat/x', waitingHtml: 'Nick' }),
				base: '/p/repo'
			}
		});
		// Strip Svelte's SSR comment anchors so the text reads as it renders.
		const text = body.replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, '');
		expect(text).toContain('feat/x · waiting on Nick');
	});

	it('leaves out "the backlog" and shows no empty line when it is all there is', () => {
		const { body } = render(ItemRow, {
			props: { item: row({ source: 'the backlog' }), base: '/p/repo' }
		});
		expect(body).not.toContain('the backlog');
		expect(body).not.toContain('class="source"');
	});
});
