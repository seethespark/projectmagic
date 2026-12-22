import { describe, expect, it } from 'vitest';
import { daysAsked, routePattern, scrub, small } from './insights.ts';

const ROUTES = [
	'/',
	'/p/[repo]',
	'/p/[repo]/i/[id]',
	'/admin/ops/errors/[fingerprint]',
	'/help/[...slug]'
];

describe('routePattern', () => {
	it('gives the route, never what was in the address', () => {
		expect(routePattern('/p/secret-repo/i/W1', ROUTES)).toBe('/p/[repo]/i/[id]');
		expect(routePattern('/p/secret-repo?q=x#y', ROUTES)).toBe('/p/[repo]');
		expect(routePattern('/p/[repo]', ROUTES)).toBe('/p/[repo]');
		expect(routePattern('/help/a/b', ROUTES)).toBe('/help/[...slug]');
		expect(routePattern('/', ROUTES)).toBe('/');
	});
	it('gives nothing of an address that is no route', () => {
		expect(routePattern('/acme/secret', ROUTES)).toBe('other');
		expect(routePattern('', ROUTES)).toBe('other');
		expect(routePattern(null, ROUTES)).toBe('other');
	});
});

describe('scrub', () => {
	const names = ['Pat Lee', 'acme', 'web-shop', 'al'];
	it('takes out names, addresses, links, handles and numbers', () => {
		const said = scrub(
			'Pat Lee (pat@x.test, @patl, 07700 900123) of ACME: see https://x.test/p/web-shop, lee says W12 broke',
			names
		);
		for (const s of ['Pat', 'Lee', 'lee', 'x.test', 'patl', '900123', 'ACME', 'web-shop', '12'])
			expect(said, s).not.toContain(s);
		expect(said).toContain('broke');
	});
	it('keeps a word that only contains a name', () => {
		expect(scrub('also the calendar', names)).toBe('also the calendar');
	});
});

it('suppresses a count under five', () => {
	expect([small(1), small(4), small(5), small(120)]).toEqual(['<5', '<5', 5, 120]);
});

it('takes a number of days between 1 and 400, and 30 when not told', () => {
	expect(daysAsked(null)).toBe(30);
	expect(daysAsked('7')).toBe(7);
	expect(daysAsked('9999')).toBe(400);
	for (const s of ['0', '-1', 'x', '1.5']) expect(daysAsked(s)).toBeNull();
});
