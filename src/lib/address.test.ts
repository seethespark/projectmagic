import { describe, expect, it } from 'vitest';
import { pathOf, shownUrl } from './address.ts';

const at = (s: string) => new URL(s, 'https://pm.test');

describe('shownUrl', () => {
	it('is the page’s own address when nothing was changed in place', () => {
		expect(shownUrl({ url: at('/p/a?job=PRO'), shallow: null }).search).toBe('?job=PRO');
	});
	it('keeps the first filter when a second is added (BUG4)', () => {
		const u = shownUrl({ url: at('/p/a'), shallow: { url: at('/p/a?status=built') } });
		u.searchParams.set('job', 'PRO');
		expect(u.search).toBe('?status=built&job=PRO');
	});
	it('is a copy, so changing it leaves the page alone', () => {
		const url = at('/p/a');
		shownUrl({ url }).searchParams.set('job', 'PRO');
		expect(url.search).toBe('');
	});
});

describe('pathOf', () => {
	it('keeps filters and drops the last action’s flags', () => {
		expect(pathOf(at('/p/a?status=built&merge=Saved+1&lag=1&pending=1'))).toBe('/p/a?status=built');
	});
});
