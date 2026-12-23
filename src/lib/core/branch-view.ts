// A project as one branch's files have it (PM37; spec.md §9.6). Pure.
//
// The sync holds each branch's files and main's, not the version they both started from, so an item
// can only be called different from main's, never "changed on this branch".
import { assembleState, type ProjectState, type RefInput, type StateInput } from './state.ts';

/** The branches the switcher offers: active work, never main, the edits branch or a deployment's. */
export function switchable(state: ProjectState): string[] {
	return state.branches
		.filter((b) => b.active && !b.isMain && !b.isEdits && !b.isDeploy)
		.map((b) => b.name);
}

/**
 * The state assembled from that branch alone, so that each item's status is what the branch's own
 * files say: no pull requests, other branches, done history or proposed statuses.
 */
export function branchState(input: StateInput, name: string): ProjectState {
	const branch = input.refs.find((r) => r.name === name)!;
	const epics = input.refs.find((r) => r.name === input.config.main)?.epics;
	const alone: RefInput = { ...branch, prs: [], active: true, epics };
	return assembleState({
		...input,
		config: { ...input.config, main: name },
		refs: [alone],
		done: [],
		inferences: []
	});
}

export type Mark = 'differs' | 'new' | 'shipped';

/** How a branch's item compares with main: null when they are the same. */
export function markFor(main: ProjectState, item: { id: string; source: string }): Mark | null {
	const there = main.items.find((i) => i.id === item.id);
	if (there) return there.source === item.source ? null : 'differs';
	return main.done.some((d) => d.id === item.id && !d.unpruned) ? 'shipped' : 'new';
}
