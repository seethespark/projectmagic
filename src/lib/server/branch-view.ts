// The branch switcher's loads (PM37; spec.md §9.6): which branch the address asks for, that branch's
// state, and how it compares with main. Read-only, from the cache.
import { markFor, switchable, type Mark } from '#lib/core/branch-view.ts';
import type { ProjectState } from '#lib/core/state.ts';
import { countEvent } from './events.ts';
import { loadProjectState, neighbours, projectState } from './project-state.ts';
import { hasCrossWaits, withCrossWaits } from './cross.ts';

export interface Switcher {
	branches: string[];
	/** The branch shown, or null for main. */
	current: {
		name: string;
		ahead: number;
		behind: number;
		pr: { number: number; url: string } | null;
	} | null;
	/** The branch asked for, when it has gone or isn't active: main is shown. */
	gone: string | null;
}

/**
 * The state to show for `?branch=`: the branch's, when it is one the switcher offers, else main's.
 * `marks` says, for a branch, how each of its items compares with main's files.
 */
export async function shownState(
	event: { locals: App.Locals; params: { repo?: string }; url: URL },
	seen?: 'list' | 'board'
): Promise<{ state: ProjectState; switcher: Switcher; marks: Record<string, Mark> }> {
	const main = await projectState(event);
	const branches = switchable(main);
	const asked = event.url.searchParams.get('branch');
	const b = asked && branches.includes(asked) ? main.branches.find((x) => x.name === asked) : null;
	if (!b)
		return {
			state: main,
			switcher: { branches, current: null, gone: asked && asked !== main.main ? asked : null },
			marks: {}
		};
	const project = event.locals.project!;
	const [alone, saved] = await Promise.all([
		loadProjectState(project.id, { branch: b.name }),
		loadProjectState(project.id, { pending: false })
	]);
	const state = hasCrossWaits(alone)
		? withCrossWaits(alone, await neighbours(event.locals), project)
		: alone;
	const marks: Record<string, Mark> = {};
	for (const it of alone.items) {
		const mark = markFor(saved, it);
		if (mark) marks[it.id] = mark;
	}
	if (seen) await countEvent('branch.viewed', seen);
	const pr = b.prs.find((p) => p.state === 'OPEN') ?? null;
	return {
		state,
		switcher: {
			branches,
			current: {
				name: b.name,
				ahead: b.ahead ?? 0,
				behind: b.behind ?? 0,
				pr: pr && { number: pr.number, url: pr.url }
			},
			gone: null
		},
		marks
	};
}
