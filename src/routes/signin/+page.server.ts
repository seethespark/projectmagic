import { fail, redirect } from '@sveltejs/kit';
import { emailPeopleOn, requestSignIn } from '#lib/server/email-people.ts';
import { say } from '#lib/text.ts';
import { emailProblem } from '#lib/core/email.ts';
import { localPath } from '#lib/server/edit-actions.ts';
import { getSignup } from '#lib/server/platform.ts';
import type { Actions, PageServerLoad } from './$types';

const MESSAGES: Record<string, string> = {
	'not-invited': 'That GitHub account has not been invited to Project Magic.',
	disabled: 'That account has been disabled.'
};

export const load: PageServerLoad = async ({ url, locals }) => {
	if (locals.user) redirect(303, '/');
	const next = url.searchParams.get('next');
	return {
		signup: await getSignup(),
		byEmail: await emailPeopleOn(),
		message: MESSAGES[url.searchParams.get('error') ?? ''] ?? null,
		href: `/auth/github${next ? `?next=${encodeURIComponent(next)}` : ''}`
	};
};

export const actions: Actions = {
	/** A link by email, for people with no GitHub account (PM70). The answer is the same for every
	 * address, so it doesn't say who has an account. */
	email: async ({ request, url }) => {
		const email = String((await request.formData()).get('email') ?? '').trim();
		const bad = emailProblem(email);
		if (bad) return fail(400, { reason: say(bad), email });
		const next = url.searchParams.get('next');
		await requestSignIn(email, (next && localPath(next)) ?? '/', url.origin);
		return { sent: email };
	}
};
