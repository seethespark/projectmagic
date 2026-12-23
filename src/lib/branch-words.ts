import type { Mark } from './core/branch-view.ts';
import { m } from './text.ts';

export const markLabel = (mark: Mark): string =>
	({ differs: m.branch_mark_differs, new: m.branch_mark_new, shipped: m.branch_mark_shipped })[
		mark
	]();
