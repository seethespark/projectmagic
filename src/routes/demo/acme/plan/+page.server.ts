import { demo } from '#lib/server/demo/index.ts';
import { planView } from '#lib/server/project-views.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = () => {
	const { state } = demo();
	return planView(state, state.plan!);
};
