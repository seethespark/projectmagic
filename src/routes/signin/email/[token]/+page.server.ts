// A sign-in link from an email (PM70). Opening it only shows the page: the button signs in.
import { sessionSecret } from '#lib/server/settings.ts';
import { readSignIn, useSignIn } from '#lib/server/email-people.ts';
import { localPath } from '#lib/server/edit-actions.ts';
import { setSession } from '#lib/server/session.ts';
import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params }) => ({
	link: await readSignIn(params.token)
});

export const actions: Actions = {
	default: async ({ params, cookies }) => {
		const r = await useSignIn(params.token);
		if (!r) return fail(410, { gone: true });
		setSession(cookies, r.userId, sessionSecret());
		redirect(303, (r.next && localPath(r.next)) ?? '/');
	}
};
