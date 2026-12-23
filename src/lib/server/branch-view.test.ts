// Which branch a page shows (PM37). The states are made up: assembling one is core/branch-view.ts's.
import { describe, expect, it, vi } from 'vitest';

const branch = (name: string, more: Record<string, unknown> = {}) => ({
	name,
	ahead: 2,
	behind: 1,
	active: true,
	isMain: false,
	isEdits: false,
	isDeploy: false,
	prs: [],
	...more
});
const main = {
	main: 'main',
	items: [],
	done: [],
	branches: [branch('main', { isMain: true }), branch('feat/a'), branch('old', { active: false })]
};
const viewed = vi.fn();
vi.mock('./project-state.ts', () => ({
	projectState: async () => main,
	loadProjectState: async () => ({ ...main, items: [] }),
	neighbours: async () => []
}));
vi.mock('./events.ts', () => ({ countEvent: viewed }));
vi.mock('./cross.ts', () => ({ hasCrossWaits: () => false, withCrossWaits: () => null }));

const { shownState } = await import('./branch-view.ts');
const show = (query: string) =>
	shownState(
		{
			locals: { project: { id: 'p' } } as never,
			params: { repo: 'orchard' },
			url: new URL(`https://pm.test/p/orchard${query}`)
		},
		'list'
	);

describe('the branch a page shows (PM37)', () => {
	it('is the one asked for, and counts it', async () => {
		const { switcher } = await show('?branch=feat%2Fa');
		expect(switcher.current).toMatchObject({ name: 'feat/a', ahead: 2, behind: 1 });
		expect(viewed).toHaveBeenCalledWith('branch.viewed', 'list');
	});

	it('is main, saying so, for a branch that has gone or has gone quiet', async () => {
		viewed.mockClear();
		for (const name of ['nope', 'old']) {
			const { state, switcher } = await show(`?branch=${name}`);
			expect(state).toBe(main);
			expect(switcher).toMatchObject({ current: null, gone: name });
		}
		expect(viewed).not.toHaveBeenCalled();
	});

	it('is main, saying nothing, when main or nothing is asked for', async () => {
		for (const query of ['', '?branch=main'])
			expect((await show(query)).switcher).toMatchObject({ current: null, gone: null });
	});
});
