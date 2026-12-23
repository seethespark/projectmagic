// A project as one branch's files have it (PM37; spec.md §9.6). Pure.
//
// The sync holds each branch's files and main's, not the version they both started from, so an item
// can only be called different from main's, never "changed on this branch".
import {
	assembleState,
	type ProjectState,
	type RefInput,
	type StateInput,
	type StoredBacklog
} from './state.ts';

/** The branches the switcher offers: active work, never main, the edits branch or a deployment's. */
export function switchable(state: ProjectState): string[] {
	return state.branches
		.filter((b) => b.active && !b.isMain && !b.isEdits && !b.isDeploy)
		.map((b) => b.name);
}

/**
 * A task folder's branch holds only the tasks it changed (PM42): the rest are main's, and a new one
 * goes after them.
 */
function overMain(main: StoredBacklog, changed: StoredBacklog | null): StoredBacklog {
	const mine = new Map((changed?.items ?? []).map((i) => [i.id, i]));
	const items = main.items.map((i) => {
		const there = mine.get(i.id);
		mine.delete(i.id);
		return there ? { ...there, start: i.start, end: i.end } : i;
	});
	const added = [...mine.values()].map((i, n) => {
		const at = main.items.length + n;
		return { ...i, start: at, end: at };
	});
	return { ...main, items: [...items, ...added] };
}

/**
 * The state assembled from that branch alone, so that each item's status is what the branch's own
 * files say: no pull requests, other branches, done history or proposed statuses.
 */
export function branchState(input: StateInput, name: string): ProjectState {
	const branch = input.refs.find((r) => r.name === name)!;
	const main = input.refs.find((r) => r.name === input.config.main);
	const epics = main?.epics;
	const backlog = main?.backlog?.taskFolder
		? overMain(main.backlog, branch.backlog)
		: branch.backlog;
	const alone: RefInput = { ...branch, backlog, prs: [], active: true, epics };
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
