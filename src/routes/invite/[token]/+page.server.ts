import { sessionSecret } from '#lib/server/settings.ts';
import { acceptByEmail, knownByEmail } from '#lib/server/email-people.ts';
import { problem } from '#lib/core/problem.ts';
import { acceptInvitation, invitationByToken } from '#lib/server/members.ts';
import { setSession } from '#lib/server/session.ts';
import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';

// Public, because someone invited by email (PM70) has no account yet: the link is what they hold.
// An invitation to a GitHub account still needs that account signed in.
export const load: PageServerLoad = async ({ params, locals, url }) => {
	const i = await invitationByToken(params.token);
	if (!i) return { invitation: null };
	const invitation = { tenantName: i.tenantName, role: i.role, to: i.githubLogin };
	if (i.email)
		return {
			invitation: { ...invitation, to: i.email },
			// Someone else who signs in by email can't take it as themselves.
			forYou:
				!locals.user ||
				!!locals.user.githubId ||
				locals.user.loginEmail?.toLowerCase() === i.email.toLowerCase(),
			me: locals.user ? (locals.user.loginEmail ?? locals.user.label) : null,
			// Signed out, they join as the person the address belongs to.
			byEmail: locals.user ? null : { email: i.email, known: await knownByEmail(i.email) }
		};
	if (!locals.user) redirect(303, `/signin?next=${encodeURIComponent(url.pathname)}`);
	return {
		invitation,
		forYou: i.githubId === locals.user.githubId,
		me: locals.user.label,
		byEmail: null
	};
};

export const actions: Actions = {
	default: async ({ params, locals, request, cookies }) => {
		const i = await invitationByToken(params.token);
		if (!i) return fail(404, { problem: problem('invitation.gone') });
		if (locals.user) {
			const r = await acceptInvitation(locals.user, i.id, !!i.email && !!locals.user.githubId);
			if (!r.ok) return fail(400, { problem: r.problem });
		} else {
			if (!i.email) redirect(303, '/signin');
			const name = String((await request.formData()).get('name') ?? '');
			const r = await acceptByEmail(params.token, name);
			if (!r.ok) return fail(400, { problem: r.problem, name });
			setSession(cookies, r.userId, sessionSecret());
		}
		redirect(303, '/');
	}
};
