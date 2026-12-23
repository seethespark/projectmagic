import { shownState } from '#lib/server/branch-view.ts';
import { boardView } from '#lib/server/project-views.ts';
import { loadDrift } from '#lib/server/delivery.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const { state, switcher, marks } = await shownState(event, 'board');
	// What git says against a status (PM40) is said of main's items only.
	const drift = switcher.current ? {} : await loadDrift(state, event.locals.project!.id);
	return { ...boardView(state, drift), switcher, marks };
};
