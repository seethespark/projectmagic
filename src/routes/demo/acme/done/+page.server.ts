import { demo } from '#lib/server/demo/index.ts';
import { doneView } from '#lib/server/project-views.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = () => {
	const { state } = demo();
	return doneView(state);
};
