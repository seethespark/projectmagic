import { error } from '@sveltejs/kit';
import { helpPage } from '#lib/server/help.ts';
import { errorBody } from '#lib/text.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ params, url }) => {
	const help = helpPage(params.page, url.origin);
	if (!help) error(404, errorBody('page.not_found'));
	return { help };
};
