import { describe, expect, it } from 'vitest';
import {
	needsAccept,
	onBehalf,
	plainMessage,
	opNeedsAccept,
	steering,
	writtenName
} from './by-email.ts';
import { applyBatch } from './batch.ts';
import { splice, type Op } from './splice.ts';

const B = `# Backlog

## Now

### AA1 Todo
**Status:** todo

Text.

### AA2 Built
**Status:** built · **Waiting:** the lawyer's read · **Change:** customer · **Reply:** 2026-12-01

### AA3 Done
**Status:** done
`;
const to = (from: string, text: string) => B.replace(from, text);

describe('what needs permission to accept (PM70)', () => {
	it.each([
		['done from todo', to('**Status:** todo', '**Status:** done')],
		['done from built', to('**Status:** built', '**Status:** done')],
		['done as Orchard writes it', to('**Status:** todo', '**Status:** done*')],
		['built, for a rule to accept', to('**Status:** todo', '**Status:** built')],
		['a routine wait', to("the lawyer's read", 'a check')],
		['another kind of change', to('**Change:** customer', '**Change:** routine')],
		['a reply nobody read', to(' · **Reply:** 2026-12-01', '')],
		['a finished item inside a body', to('Text.', 'Text.\n\n### AA9 New\n**Status:** done')],
		['a second item with a done one’s id', to('Text.', 'Text.\n\n### AA3 Again\n**Status:** done')],
		['another id on a done item', to('### AA3', '### AA8')],
		['dropping a specific wait', to("the lawyer's read", '')],
		[
			'a kind of change on a todo item',
			to('**Status:** todo', '**Status:** todo · **Change:** routine')
		],
		[
			'a kind of change through the waiting text',
			to('**Status:** todo', '**Status:** blocked · **Waiting:** x · **Change:** routine')
		],
		[
			'a new item with a kind of change',
			to('Text.', 'Text.\n\n### AA9 New\n**Status:** todo · **Change:** routine')
		]
	])('%s', (_, after) => expect(needsAccept(B, after)).toBeTruthy());

	it('judges a wait before an item is built too', () => {
		const blocked = to(
			'**Status:** todo',
			'**Status:** blocked · **Waiting:** the supplier’s quote'
		);
		const as = (w: string) => blocked.replace('the supplier’s quote', w);
		expect(needsAccept(blocked, as('a check'))?.params?.id).toBe('AA1');
		expect(needsAccept(blocked, B)?.params?.id).toBe('AA1');
		expect(needsAccept(blocked, as('the new supplier'))).toBeNull();
		expect(needsAccept(as("Dr Patel's review"), as('a check'))?.params?.id).toBe('AA1');
		expect(needsAccept(as("Dr Patel's review"), as("Sam's check"))?.params?.id).toBe('AA1');
		expect(needsAccept(as("the lawyer's read"), as("Sam's check"))?.params?.id).toBe('AA1');
		expect(needsAccept(as("the lawyer's read"), as("the new lawyer's read"))).toBeNull();
		expect(needsAccept(as("Sam's check"), as("Sam's check").replace('Text.', 'More.'))).toBeNull();
		expect(needsAccept(as("Sam's check"), as('a check'))?.params?.id).toBe('AA1');
		expect(needsAccept(as("Dr Patel's review"), as("Dr Patel's second review"))).toBeNull();
		expect(needsAccept(B, blocked)).toBeNull();
	});

	it('lets them edit or comment on an item that waits on a named check', () => {
		const built = to('**Status:** todo', "**Status:** built · **Waiting:** Sam's check");
		const retitled = splice(built, { op: 'edit', id: 'AA1', change: { title: 'Renamed' } });
		expect(needsAccept(built, retitled)).toBeNull();
		const comment: Op = {
			op: 'comment',
			id: 'AA1',
			by: 'Pat Lee',
			named: true,
			date: '2026-12-18',
			text: 'Not yet.'
		};
		const commented = splice(built, comment);
		expect(commented).toContain("**Status:** todo · **Waiting:** Sam's check");
		expect(needsAccept(built, commented)).toBeNull();
	});

	it.each([
		['text of a todo item', to('Text.', 'Other text.')],
		['starting or blocking', to('**Status:** todo', '**Status:** blocked · **Waiting:** us')],
		['sending a built item back', to('**Status:** built', '**Status:** todo')],
		['a built item’s title', to('AA2 Built', 'AA2 Nearly')],
		['removing a done item', B.split('### AA3')[0]]
	])('not %s', (_, after) => expect(needsAccept(B, after)).toBeNull());

	it('answers for one edit before it is held', () => {
		const item = '### AA1 Todo\n**Status:** todo\n';
		const meta = (value: string) => [{ key: 'Status', value }];
		const edit = (v: string) => ({ op: 'edit' as const, id: 'AA1', change: { meta: meta(v) } });
		expect(opNeedsAccept(edit('done'), item)?.params?.id).toBe('AA1');
		expect(opNeedsAccept(edit('blocked'), item)).toBeNull();
		const add = (v: string) => ({
			op: 'add' as const,
			item: { id: 'AA7', title: 'T', meta: meta(v) },
			to: { section: 3, at: 'end' as const }
		});
		expect(opNeedsAccept(add('built'), null)?.params?.id).toBe('AA7');
		expect(opNeedsAccept(add('todo'), null)).toBeNull();
	});

	it('turns down one edit in a batch and applies the rest', () => {
		const edit = (id: string, item: string, v: string) => ({
			id,
			base: null,
			op: { op: 'edit' as const, id: item, change: { meta: [{ key: 'Status', value: v }] } }
		});
		const r = applyBatch(B, [edit('e1', 'AA2', 'done'), edit('e2', 'AA1', 'blocked')], (_, a, b) =>
			needsAccept(a, b) ? 'refused' : null
		);
		expect(r.applied).toEqual(['e2']);
		expect(r.conflicts).toMatchObject([{ id: 'e1' }]);
		expect(r.text).toContain('**Status:** built');
	});
});

it('writes commit messages without what was typed', () => {
	expect(plainMessage('Backlog: add AA4 Fixes #12 [skip ci] @acme/all')).toBe('Backlog: add AA4');
	expect(plainMessage('Backlog: 2 edits (AA1, AA#2)')).toBe('Backlog: 2 edits (AA1, AA2)');
	expect(plainMessage('Backlog: accept AA1, AA2 and 3 more')).toBe(
		'Backlog: accept AA1, AA2 and 3 more'
	);
	expect(plainMessage('[skip ci]')).toBe('Backlog: edit');
});

it('writes a name that can’t mention anyone or add markdown', () => {
	expect(writtenName('Pat O’Lee-Žižek')).toBe('Pat O’Lee-Žižek');
	expect(writtenName('@claude [x](http://e) **do** `it`')).toBe('claude xhttpe do it');
	expect(writtenName('@@')).toBe('someone');
	expect(onBehalf(['Pat', 'Pat', 'Sam'])).toBe(
		'Made in Project Magic by Pat, Sam, with no GitHub account.'
	);
});

it('knows the files that steer agents', () => {
	for (const p of [
		'AGENTS.md',
		'web/CLAUDE.md',
		'.projectmagic.yml',
		'.github/workflows/a.yml',
		'web/.claude/a.md'
	])
		expect(steering(p), p).toBe(true);
	expect(steering('docs/backlog.md')).toBe(false);
});
