// Ids outside the database (PM91, docs/data-design.md §5.2): a registered prefix and Crockford base32,
// as plinth's `ids` writes them, and only the canonical form parses.
import { describe, expect, it } from 'vitest';
import { formatId, isUuid, parseId } from './ids.ts';

describe('formatId', () => {
	it('writes the prefix and 26 Crockford characters, as plinth does (vector from plinth ids.Format)', () => {
		expect(formatId('account', '00000000-0000-0000-0000-000000000000')).toBe(
			'acc_00000000000000000000000000'
		);
		expect(formatId('tenant', 'ffffffff-ffff-ffff-ffff-ffffffffffff')).toBe(
			'ten_7ZZZZZZZZZZZZZZZZZZZZZZZZZ'
		);
		expect(formatId('project', '0193d1e2-7c4a-7b3e-9f00-0123456789ab')).toBe(
			'prj_01JF8Y4Z2AFCZ9Y0014D2PF2DB'
		);
	});
});

describe('parseId', () => {
	const uuid = '0193d1e2-7c4a-7b3e-9f00-0123456789ab';
	it('reads back what formatId wrote', () => {
		for (const kind of ['account', 'tenant', 'project', 'tier'] as const)
			for (let i = 0; i < 200; i++) {
				const u = crypto.randomUUID();
				expect(parseId(kind, formatId(kind, u))).toBe(u);
			}
	});
	it('refuses another kind’s id', () => {
		expect(parseId('tenant', formatId('project', uuid))).toBeNull();
	});
	it('accepts only the canonical form', () => {
		const id = formatId('project', uuid);
		expect(parseId('project', id.toLowerCase())).toBeNull();
		expect(parseId('project', id + '0')).toBeNull();
		expect(parseId('project', id.slice(0, -1))).toBeNull();
		expect(parseId('project', 'prj_8' + id.slice(5))).toBeNull(); // over 128 bits
		expect(parseId('project', id.replace(/.$/, 'U'))).toBeNull(); // not in the alphabet
		expect(parseId('project', uuid)).toBeNull();
		expect(parseId('project', '12')).toBeNull();
	});
});

describe('isUuid', () => {
	it('is true only for a lowercase hyphenated uuid', () => {
		expect(isUuid('0193d1e2-7c4a-7b3e-9f00-0123456789ab')).toBe(true);
		expect(isUuid('0193D1E2-7C4A-7B3E-9F00-0123456789AB')).toBe(false);
		expect(isUuid('12')).toBe(false);
	});
});
