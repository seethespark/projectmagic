import { projectState } from '#lib/server/project-state.ts';
import { boardView } from '#lib/server/project-views.ts';
import { loadDrift } from '#lib/server/delivery.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params }) => {
	const s = await projectState({ locals, params });
	return boardView(s, await loadDrift(s, locals.project!.id));
};
