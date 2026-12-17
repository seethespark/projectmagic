// A link from an email (PM44). Opening it only shows the page: the button does it.
import { readEmailLink, useEmailLink } from '#lib/server/email.ts';
import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params }) => {
	const l = await readEmailLink('unsubscribe', params.token);
	return { link: l && { login: l.login, email: l.email, done: l.done } };
};

export const actions: Actions = {
	default: async ({ params }) =>
		(await useEmailLink('unsubscribe', params.token)) ? { done: true } : fail(410, { done: false })
};
