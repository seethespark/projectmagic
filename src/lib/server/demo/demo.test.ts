import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { STATUS_ORDER } from '#lib/format.ts';
import { summarise } from '../summary.ts';
import { boardView, itemView, listView, planView } from '../project-views.ts';
import { demo, DEMO_BASE, DEMO_GITHUB, demoLink } from './index.ts';

const NOW = Date.parse('2026-12-17T12:00:00Z');

describe('the demo project (PM74)', () => {
	const { state, drift, evidence } = demo(NOW);
	const status = (id: string) => state.items.find((i) => i.id === id)!.status;

	it('has an item in every open status, and shipped ones', () => {
		expect(new Set(state.items.map((i) => i.status))).toEqual(
			new Set(STATUS_ORDER.filter((s) => s !== 'done'))
		);
		expect(state.done).toHaveLength(3);
	});

	it('derives statuses from its branches and pull requests, as a project does', () => {
		expect(status('AW12')).toBe('in progress'); // main says todo; its branch has started
		expect(status('AW9')).toBe('in review'); // its pull request is open
		expect(drift.AW15).toMatchObject([{ kind: 'stalled' }]);
		expect(evidence.AW7).toMatchObject({
			pr: { number: 38 },
			ci: 'success',
			criteria: { done: 2, total: 3 }
		});
		expect(state.branches.filter((b) => b.unlinked).map((b) => b.name)).toEqual(['spike/hosting']);
	});

	it('shows one deliberate disagreement, and no mistakes of its own', () => {
		expect(state.health).toMatchObject({
			warnings: [],
			dangling: [],
			unknownTasks: [],
			assignees: [],
			changes: [],
			epics: []
		});
		expect(state.health.disagreements).toEqual([
			'AW7: backlog says built, plan task 3.3 says done'
		]);
	});

	it('has work waiting on a person', () => {
		expect(summarise(state, NOW).waiting.map((w) => w.id)).toEqual(['AW7', 'AW10', 'AW17']);
	});

	it('links only within the demo', () => {
		const shown = JSON.stringify([
			listView(state, drift),
			boardView(state, drift),
			planView(state, state.plan!),
			state.items.map((i) =>
				itemView(state, i, { drift: drift[i.id] ?? [], evidence: evidence[i.id] ?? null })
			)
		]);
		const hrefs = [...shown.matchAll(/(?:href=\\"|"(?:url|preview)":")([^"\\]+)/g)].map(
			(m) => m[1]
		);
		expect(hrefs.length).toBeGreaterThan(5);
		expect(hrefs.filter((h) => !h.startsWith(DEMO_BASE) && !h.startsWith(DEMO_GITHUB))).toEqual([]);
	});

	it('says what each link to GitHub would open, and nothing for others', () => {
		const paths = [
			'',
			...state.branches.flatMap((b) => [`tree/${b.name}`, ...b.prs.map((p) => `pull/${p.number}`)]),
			...Object.values(evidence).flatMap((e) => [
				`pull/${e.pr!.number}`,
				e.preview!.slice(DEMO_GITHUB.length + 1)
			]),
			...state.done.flatMap((d) => [`commit/${d.commit}`, `pull/${d.pr}`]),
			'blob/main/backlog.md'
		];
		for (const p of paths) expect(demoLink(p), p).not.toBeNull();
		expect(demoLink('blob/main/backlog.md')!.file).toContain('### AW12');
		for (const p of ['blob/main/.env', 'blob/main/constructor', 'tree/nope', 'pull/999', 'x'])
			expect(demoLink(p), p).toBeNull();
	});
});

/** Every module a file imports for its values, followed through src: type imports are erased. */
function reaches(entry: string, seen = new Set<string>()): Set<string> {
	if (seen.has(entry)) return seen;
	seen.add(entry);
	if (!/\.(ts|svelte)$/.test(entry)) return seen;
	const text = readFileSync(entry, 'utf8');
	for (const m of text.matchAll(
		/(?:^|\n)\s*(?:import|export)\s+(?!type\b)(?:[^'";]*?\sfrom\s+)?'([^']+)'|import\('([^']+)'\)/g
	)) {
		const spec = m[1] ?? m[2];
		const path = spec.startsWith('#lib/')
			? join('src/lib', spec.slice(5))
			: spec.startsWith('.')
				? join(dirname(entry), spec)
				: null;
		if (path && existsSync(path) && statSync(path).isFile()) reaches(path, seen);
		else seen.add(spec);
	}
	return seen;
}

const files = (dir: string): string[] =>
	readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
		e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)]
	);

describe('the demo stays apart from the access rules (PM74)', () => {
	it('never reaches the database, GitHub or anyone’s projects', () => {
		// The walk finds the database from a real project's page, so finding none below means something.
		expect(reaches('src/routes/p/[repo]/+page.server.ts')).toContain('src/lib/server/db.ts');

		const all = new Set(files('src/routes/demo').flatMap((f) => [...reaches(f)]));
		expect(all).toContain('src/lib/server/project-views.ts');
		for (const bad of ['db', 'projects', 'project-state', 'github-client', 'sync', 'tenants'])
			expect(all, bad).not.toContain(`src/lib/server/${bad}.ts`);
		// Packages aside, the only modules left unfollowed are SvelteKit's browser ones: not the
		// environment, the database driver or an alias the walk doesn't know.
		expect([...all].filter((m) => m === 'postgres' || /^[$#]/.test(m)).sort()).toEqual([
			'$app/forms',
			'$app/navigation',
			'$app/state'
		]);
	});

	it('has no actions or endpoints, so nothing can be sent to it', () => {
		for (const f of files('src/routes/demo')) {
			expect(resolve(f)).not.toMatch(/\+server\.ts$/);
			expect(readFileSync(f, 'utf8')).not.toMatch(/export const actions/);
		}
	});
});
