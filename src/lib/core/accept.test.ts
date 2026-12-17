import { describe, expect, it } from 'vitest';
import {
	describeAcceptance,
	routineCheck,
	rulesBehind,
	verdict,
	type BuiltItem,
	type MergedPr
} from './accept.ts';
import type { PrEvidence } from './evidence.ts';

const people = ['nickwhiteley', 'sam-lee'];
const item = (over: Partial<BuiltItem> = {}): BuiltItem => ({
	id: 'PM1',
	status: 'built',
	statusRule: 4,
	change: 'routine',
	waiting: 'Nick’s check',
	comment: null,
	reply: null,
	unsaved: false,
	...over
});
const pr = (over: Partial<PrEvidence> = {}, number = 9, at = '2026-12-01'): MergedPr => ({
	number,
	at,
	backlog: ['pm1'],
	evidence: {
		additions: 1,
		deletions: 0,
		files: 1,
		ci: 'success',
		preview: null,
		approvals: [],
		mergedBy: 'nickwhiteley',
		...over
	}
});
const internal = { policy: 'internal', approval: 'review' } as const;
const all = { policy: 'all', approval: 'review' } as const;

describe('routineCheck', () => {
	it.each([
		null,
		'',
		'a check',
		'check',
		"Nick's check",
		'**Nick’s** check.',
		"@sam-lee's review",
		"a person's check",
		'the owner’s acceptance check',
		'your review',
		'a quick look'
	])('%s is only the routine check', (w) => expect(routineCheck(w, people)).toBe(true));

	it.each([
		"the lawyer's read",
		"the lawyer's review",
		"Lawyer's check",
		"the accountant's check",
		"Nick's check on a phone",
		"Nick's check of the new wording",
		'a check on a phone, where it was reported',
		'legal review',
		'security review',
		'PM12'
	])('%s is something specific', (w) => expect(routineCheck(w, people)).toBe(false));
});

describe('verdict', () => {
	const rule = (i: BuiltItem, r: Parameters<typeof verdict>[1], prs: MergedPr[] = [pr()]) =>
		verdict(i, r, prs, people);

	it('covers nothing under none', () => {
		expect(rule(item(), { policy: 'none', approval: 'review' }).rule).toBeNull();
	});

	it('covers routine under internal, and never customer-facing', () => {
		expect(rule(item(), internal)).toEqual({
			rule: 'accept: internal (routine)',
			why: null,
			autoWhy: null
		});
		expect(rule(item({ change: 'customer' }), internal).why).toBe('customers will notice it');
		expect(rule(item({ change: 'customer' }), all).rule).toBe('accept: all');
	});

	it('covers reviewed under internal only once a person approved every pull request', () => {
		const reviewed = item({ change: 'reviewed' });
		expect(rule(reviewed, internal).why).toBe('no person approved PR #9');
		expect(rule(reviewed, internal, [pr({ approvals: ['sam-lee'] })]).rule).toBe(
			'accept: internal (approved by @sam-lee in PR #9)'
		);
		expect(
			rule(reviewed, internal, [
				pr({ approvals: ['sam-lee'] }, 12, '2026-12-05'),
				pr({}, 9, '2026-12-01')
			]).why
		).toBe('no person approved PR #9');
		expect(rule(reviewed, internal, []).why).toMatch(/no merged pull request/);
		expect(rule(reviewed, internal, [pr({ approvals: undefined })]).why).toMatch(
			/haven’t been read/
		);
		expect(rule(reviewed, internal, [{ ...pr(), evidence: null }]).rule).toBeNull();
	});

	it('lets a person’s merge count only where the project says so', () => {
		const reviewed = item({ change: 'reviewed' });
		const merge = { policy: 'internal', approval: 'merge' } as const;
		expect(rule(reviewed, merge).rule).toBe('accept: internal (PR #9 merged by @nickwhiteley)');
		expect(rule(reviewed, merge, [pr({ mergedBy: null })]).why).toMatch(/approved or merged/);
	});

	it('waits for something specific, a conversation or an unsaved edit, under every policy', () => {
		for (const r of [internal, all]) {
			expect(rule(item({ waiting: 'the lawyer’s read' }), r).why).toMatch(/specific/);
			expect(rule(item({ reply: '2026-12-01' }), r).why).toMatch(/reply/);
			expect(rule(item({ comment: '2026-12-01' }), r).why).toMatch(/comment/);
			expect(rule(item({ unsaved: true }), r).why).toMatch(/reached main/);
		}
	});

	it('only accepts what main’s meta line says is built', () => {
		expect(rule(item({ status: 'in review', statusRule: 2 }), all).rule).toBeNull();
		expect(rule(item({ statusRule: 5 }), all).rule).toBeNull();
	});

	it('needs a merged pull request whose CI passed to accept by itself', () => {
		expect(rule(item(), all, []).autoWhy).toBe('no merged pull request names it');
		expect(rule(item(), all, [pr({ ci: 'failure' })]).autoWhy).toBe('CI failed on PR #9');
		expect(rule(item(), all, [pr({ ci: 'pending' })]).autoWhy).toMatch(/hadn’t finished/);
		expect(rule(item(), all, [pr({ ci: null })]).autoWhy).toBe('no CI result for PR #9');
		expect(rule(item(), all, [{ ...pr(), evidence: null }]).autoWhy).toBe('no CI result for PR #9');
		// The newest decides: a later fix passed.
		expect(rule(item(), all, [pr({ ci: 'failure' }), pr({}, 12, '2026-12-05')]).autoWhy).toBeNull();
	});
});

describe('rulesBehind', () => {
	const accepted = [
		{ itemId: 'PM1', at: '2026-12-01', by: null, rule: 'accept: all' },
		{ itemId: 'PM2', at: '2026-12-01', by: 'sam', rule: null },
		{ itemId: 'PM12', at: '2026-12-01', by: null, rule: 'accept: internal (routine)' }
	];
	const texts: Record<string, string> = { BUG1: 'Broken since PM12, not PM2 or PM1-a or web:PM1.' };
	const ids = (cited: string[], before = '2026-12-10') =>
		rulesBehind(cited, (id) => texts[id] ?? null, accepted, before).map((a) => a.itemId);
	it('finds items the fix names, and those the bug’s text mentions', () => {
		expect(ids(['pm1'])).toEqual(['PM1']);
		expect(ids(['BUG1'])).toEqual(['PM12']);
		expect(ids(['PM2'])).toEqual([]);
		expect(ids([])).toEqual([]);
		// Accepted only after the fix merged: it is the fix, not the cause.
		expect(ids(['PM1'], '2026-11-30')).toEqual([]);
	});
});

it('describes an acceptance', () => {
	expect(describeAcceptance(['PM1', 'PM2'], false)).toBe('Backlog: accept PM1, PM2');
	expect(describeAcceptance(['PM1'], true)).toBe('Backlog: accept PM1 (by the accept setting)');
	expect(describeAcceptance([...'abcdefghij'], false)).toMatch(/h and 2 more$/);
});
