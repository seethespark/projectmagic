import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { auditAction } from './audit-words.ts';

// Every action in spec.md §17.9's list, read from the spec itself so a new action there fails here.
const spec = readFileSync(new URL('../../spec.md', import.meta.url), 'utf8');
const actionsSentence = spec
	.match(/The actions: ([\s\S]*?)\. Targets are/)![1]
	.replace(/\([^)]*\)/g, ''); // (`via` invitation or github) is a note, not an action
// `tenant.approve|suspend|…` expands with the prefix it starts with.
const ACTIONS = [...actionsSentence.matchAll(/`([^`]+)`/g)].flatMap((m) => {
	const parts = m[1].split('|').map((a) => a.trim());
	const prefix = parts[0].includes('.') ? parts[0].slice(0, parts[0].indexOf('.') + 1) : '';
	return parts.map((a) => (a.includes('.') ? a : prefix + a));
});

describe('audit actions in words (PM81)', () => {
	it('spec.md §17.9 lists actions', () => {
		expect(ACTIONS.length).toBeGreaterThan(30);
	});

	it.each(ACTIONS)('%s has words, not its code', (action) => {
		expect(auditAction(action)).not.toBe(action);
	});

	it('an unknown action keeps its code', () => {
		expect(auditAction('something.new')).toBe('something.new');
	});

	it('a support session says why', () => {
		expect(auditAction('support.opened', { reason: 'cannot sync', minutes: 60 })).toContain(
			'cannot sync'
		);
		expect(auditAction('support.opened', null)).not.toContain('{reason}');
	});
});
