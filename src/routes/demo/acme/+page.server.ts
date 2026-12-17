import { demo } from '#lib/server/demo/index.ts';
import { listView } from '#lib/server/project-views.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = () => {
	const { state, drift } = demo();
	return listView(state, drift);
};
