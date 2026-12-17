import { describe, expect, it } from 'vitest';
import { confirmEmail, digestEmail, emailProblem } from './email.ts';
import type { DigestItem } from './evidence.ts';

const links = { settings: 'https://pm.test/settings#email', unsubscribe: 'https://pm.test/u/x' };
const item = (o: Partial<DigestItem> = {}): DigestItem => ({
	id: 'W1',
	title: 'Opening hours',
	kind: 'built',
	waiting: 'the check',
	days: 2,
	url: 'https://pm.test/p/web/i/W1',
	...o
});

describe('emailProblem', () => {
	it('accepts an ordinary address', () => {
		for (const s of ['a@b.co', ' ana.b+pm@mail.example.com ']) expect(emailProblem(s)).toBeNull();
	});
	it('refuses what isn’t one address', () => {
		for (const s of [
			'',
			'ana',
			'ana@localhost',
			'a@b.co, c@d.co',
			'Ana <a@b.co>',
			'a@b.co\nBcc: c@d.co',
			`${'a'.repeat(250)}@b.co`
		])
			expect(emailProblem(s), s).not.toBeNull();
	});
});

describe('digestEmail', () => {
	it('is nothing when nothing waits', () => {
		expect(digestEmail([{ name: 'web', url: 'x', items: [] }], links)).toBeNull();
	});

	it('lists what waits, with the links, in HTML and in text', () => {
		const m = digestEmail([{ name: 'web', url: 'https://pm.test/p/web', items: [item()] }], links)!;
		expect(m.subject).toBe('1 item is waiting on a person in Project Magic');
		expect(m.text).toContain('- W1 Opening hours (to check, 2d): the check');
		for (const body of [m.html, m.text])
			for (const s of ['https://pm.test/p/web/i/W1', links.unsubscribe, links.settings])
				expect(body).toContain(s);
	});

	it('escapes what came from a repository', () => {
		const items = [
			item({ title: '<img src=x onerror=1>', waiting: '<a href="http://evil">x</a>' })
		];
		const m = digestEmail([{ name: '<b>web</b>', url: 'https://pm.test/"x', items }], links)!;
		expect(m.html).not.toMatch(/<img|<b>web|href="http:\/\/evil|test\/"x/);
	});

	it('puts what needs the person first, and is sent for that alone', () => {
		const n = {
			title: 'Acme: <web> isn’t syncing',
			text: 'Refresh it.',
			url: 'https://pm.test/p/web'
		};
		const alone = digestEmail([], links, [n])!;
		expect(alone.subject).toBe('1 thing needs you in Project Magic');
		expect(alone.html).toContain('&lt;web&gt;');
		expect(alone.html).not.toContain('waiting on a person');
		const both = digestEmail([{ name: 'web', url: 'x', items: [item()] }], links, [n, n])!;
		expect(both.subject).toBe(
			'2 things need you, and 1 item is waiting on a person in Project Magic'
		);
		expect(both.text.indexOf('Refresh it.')).toBeLessThan(both.text.indexOf('W1'));
	});

	it('cuts a long project short, and says by how much', () => {
		const items = Array.from({ length: 23 }, (_, i) => item({ id: `W${i}` }));
		const m = digestEmail([{ name: 'web', url: 'https://pm.test/p/web', items }], links)!;
		expect(m.subject).toContain('23 items are');
		expect(m.text).toContain('and 3 more');
		expect(m.text).not.toContain('W20 ');
	});
});

it('confirmEmail says who gave the address', () => {
	const m = confirmEmail('ana', 'https://pm.test/c/x', 'https://pm.test');
	for (const body of [m.html, m.text]) {
		expect(body).toContain('@ana');
		expect(body).toContain('https://pm.test/c/x');
	}
});
