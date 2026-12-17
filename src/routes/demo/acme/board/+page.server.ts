import { demo } from '#lib/server/demo/index.ts';
import { boardView } from '#lib/server/project-views.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = () => {
	const { state, drift } = demo();
	return boardView(state, drift);
};
