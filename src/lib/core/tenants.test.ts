import { describe, expect, it } from 'vitest';
import { chooseSlug, nameProblem, parseSignup, slugify, slugProblem } from './tenants.ts';

describe('slugify', () => {
	it.each([
		['Acme Ltd', 'acme-ltd'],
		['  Café  Münster! ', 'cafe-munster'],
		['A&O Shearman', 'a-o-shearman'],
		["Ana's Bakery", 'anas-bakery'],
		['Ana’s Bakery', 'anas-bakery'],
		['x'.repeat(60), 'x'.repeat(40)],
		['ab-'.repeat(20), 'ab-'.repeat(13) + 'a']
	])('%j -> %j', (name, slug) => expect(slugify(name)).toBe(slug));
});

describe('chooseSlug (PM81)', () => {
	const none = () => false;
	it.each([
		['Acme Ltd', 'acme-ltd'],
		['AB', 'team'],
		['日本', 'team'],
		['Admin', 'team'],
		['Support!', 'team'],
		['x'.repeat(60), 'x'.repeat(40)]
	])('makes %j work: %j', (name, slug) => expect(chooseSlug(name, none)).toBe(slug));

	it('suffixes a taken address, within 40 characters', () => {
		expect(chooseSlug('Acme Ltd', (s) => s === 'acme-ltd')).toBe('acme-ltd-2');
		expect(chooseSlug('Acme Ltd', (s) => s === 'acme-ltd' || s === 'acme-ltd-2')).toBe(
			'acme-ltd-3'
		);
		const long = 'x'.repeat(60);
		const slug = chooseSlug(long, (s) => s === 'x'.repeat(40));
		expect(slug).toBe(`${'x'.repeat(38)}-2`);
		expect(slug.length).toBeLessThanOrEqual(40);
	});

	it('falls back and suffixes the fallback', () => {
		expect(chooseSlug('Admin', (s) => s === 'team')).toBe('team-2');
	});
});

describe('slugProblem', () => {
	it('accepts a good slug', () => expect(slugProblem('acme-ltd')).toBeNull());
	it.each(['ab', 'Acme', 'has space', '-lead', 'trail-', 'x'.repeat(41), 'admin'])(
		'refuses %j',
		(s) => expect(slugProblem(s)).not.toBeNull()
	);
});

describe('nameProblem', () => {
	it('wants 2 to 80 characters', () => {
		expect(nameProblem(' ')).not.toBeNull();
		expect(nameProblem('Acme')).toBeNull();
		expect(nameProblem('x'.repeat(81))).not.toBeNull();
	});
});

describe('parseSignup', () => {
	it('defaults to closed', () => {
		expect(parseSignup(undefined)).toBe('closed');
		expect(parseSignup('anything')).toBe('closed');
		expect(parseSignup('open')).toBe('open');
		expect(parseSignup('approval')).toBe('approval');
	});
});
