// What the hook shows for a refused page (BUG5): see #lib/server/refused.ts.
import { REFUSALS, type Refusal } from '#lib/server/refused.ts';
import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { errorBody } from '#lib/text.ts';

export const load: PageServerLoad = ({ params }) => {
	const r = Object.hasOwn(REFUSALS, params.why)
		? REFUSALS[params.why as Refusal]
		: REFUSALS['not-found'];
	error(r.status, errorBody(r.code));
};
