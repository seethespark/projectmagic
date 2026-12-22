// The help (PM98) against the app it describes: every page is listed, every screen has a section, and no
// link in it goes nowhere.
import { existsSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HELP_FOR, HELP_PAGES, helpFor, manifestFor } from '#lib/core/help.ts';
import { helpIndex, helpPage } from './help.ts';
import { ROUTES } from './routes.ts';

const HERE = 'https://pm.example.com';
const pages = new Map(HELP_PAGES.map((p) => [p.slug, helpPage(p.slug, HERE)!]));
const idsIn = (html: string) =>
	new Set([...html.matchAll(/<h[1-4] id="([^"]+)"/g)].map((x) => x[1]));
const exists = (to: string) => {
	const [slug, id] = to.split('#');
	const page = pages.get(slug);
	return !!page && (!id || idsIn(page.html).has(id));
};

describe('the help pages (PM98)', () => {
	it('lists each file once, with a title', () => {
		const files = readdirSync('help').map((f) => f.replace(/\.md$/, ''));
		expect(HELP_PAGES.map((p) => p.slug).sort()).toEqual(files.sort());
		for (const p of helpIndex()) expect(p.title, p.slug).not.toBe('');
	});

	it('has a section for every signed-in screen', () => {
		const screens = Object.keys(ROUTES).filter(
			(id) =>
				(id === '/' || ROUTES[id].kind !== 'public') && existsSync(`src/routes${id}/+page.svelte`)
		);
		expect(screens.length).toBeGreaterThan(30);
		expect(screens.filter((id) => !HELP_FOR[id])).toEqual([]);
		expect(Object.keys(HELP_FOR).filter((id) => !ROUTES[id])).toEqual([]);
	});

	it('sends each screen and each error to a section that is there', () => {
		const links = [
			...Object.keys(HELP_FOR).map((r) => helpFor(r)),
			helpFor(null, 500),
			helpFor('/', 404)
		];
		expect(links.filter((l) => !exists(l.replace('/help/', '')))).toEqual([]);
		expect(helpFor('/nowhere')).toBe('/help');
		expect(helpFor(null)).toBe('/help');
		expect(helpFor('constructor')).toBe('/help');
	});

	it('has no broken link, and no value left to fill in', () => {
		for (const [slug, page] of pages) {
			expect(page.html, slug).not.toContain('{{');
			for (const [, href] of page.html.matchAll(/href="([^"]+)"/g)) {
				if (href.startsWith('https://')) continue;
				const ok = href.startsWith('/help/')
					? exists(href.slice('/help/'.length))
					: !!ROUTES[href.split('#')[0]];
				expect(ok, `${slug} links to ${href}`).toBe(true);
			}
		}
	});

	it('gives the values for the copy it is read on', () => {
		expect(pages.get('set-up-github-app')!.html).toContain(`${HERE}/auth/github/callback`);
		const slack = pages.get('set-up-slack')!.html;
		expect(slack).toContain(`request_url: ${HERE}/api/slack/interact`);
		expect(slack).not.toContain('projectmagic.work');
		expect(slack.match(/slack\/installed/g)).toHaveLength(1);
	});

	it('leaves the hosted service’s own manifest as it is, but for its comments', () => {
		const text =
			'# How to use this\na: https://projectmagic.work/x\n  # why\nb: https://www.projectmagic.work/x\n';
		expect(manifestFor(text, 'https://www.projectmagic.work')).toBe(
			'a: https://projectmagic.work/x\n  # why\nb: https://www.projectmagic.work/x'
		);
	});

	it('has no page by another name', () => {
		expect(helpPage('nope', HERE)).toBeNull();
		expect(helpPage('../README', HERE)).toBeNull();
	});
});
