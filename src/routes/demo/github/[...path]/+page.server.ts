import { demoLink } from '#lib/server/demo/index.ts';
import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

// Stands in for GitHub: the demo's repository doesn't exist, so its links say what they would open.
export const load: PageServerLoad = ({ params }) => {
	const link = demoLink(params.path);
	if (!link) error(404, 'Not found');
	return link;
};
