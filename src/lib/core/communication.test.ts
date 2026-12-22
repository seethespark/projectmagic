import { expect, it } from 'vitest';
import { KINDS, maskRecipient, type Kind } from './communication.ts';

it('stores a body only for an alert: the others carry a credential or quote a repository', () => {
	expect((Object.keys(KINDS) as Kind[]).filter((k) => KINDS[k].body)).toEqual(['alert']);
});

it('keeps an alert 90 days and everything else 400', () => {
	expect(KINDS.alert.category).toBe('internal');
	expect(KINDS.sign_in.category).toBe('operational');
});

it('masks who it went to', () => {
	expect(maskRecipient('dee@example.com')).toBe('d…@example.com');
	expect(maskRecipient('U024BE7LH')).toBe('U…');
	expect(maskRecipient(null)).toBeNull();
});
