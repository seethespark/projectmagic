import { projectState } from '#lib/server/project-state.ts';
import { doneView } from '#lib/server/project-views.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params }) =>
	doneView(await projectState({ locals, params }));
