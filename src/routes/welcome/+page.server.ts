import { nameProblem, slugify, slugProblem } from '#lib/core/tenants.ts';
import { emailProblem } from '#lib/core/email.ts';
import { emailDeclined, emailPrompt, setEmail } from '#lib/server/email.ts';
import { getSignup } from '#lib/server/platform.ts';
import { acceptInvitation, invitationsFor } from '#lib/server/members.ts';
import { createTenant } from '#lib/server/tenants.ts';
import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';

/** A platform admin may always create a tenant, and is never made to wait for approval. */
const canCreate = (signup: string, platformAdmin: boolean) => signup !== 'closed' || platformAdmin;

export const load: PageServerLoad = async ({ locals, url }) => {
	const signup = await getSignup();
	const admin = locals.user!.platformRole === 'admin';
	return {
		full: url.searchParams.get('full'),
		signup,
		canCreate: canCreate(signup, admin),
		askEmail: (await emailPrompt(locals.user!.id))?.kind === 'ask',
		waits: signup === 'approval' && !admin,
		tenants: locals.tenants.map((t) => ({ name: t.name, status: t.status })),
		invitations: await invitationsFor(locals.user!.githubId)
	};
};

export const actions: Actions = {
	accept: async ({ locals, request }) => {
		const r = await acceptInvitation(
			{ id: locals.user!.id, githubId: locals.user!.githubId },
			String((await request.formData()).get('invitation'))
		);
		if (!r.ok) return fail(400, { accept: r.reason });
		redirect(303, '/');
	},
	create: async ({ locals, request, url }) => {
		const signup = await getSignup();
		const admin = locals.user!.platformRole === 'admin';
		if (!canCreate(signup, admin))
			return fail(403, { reason: 'New teams are not being created at the moment.' });
		const form = await request.formData();
		const name = String(form.get('name') ?? '');
		const slug = String(form.get('slug') ?? '').trim() || slugify(name);
		// Optional (PM82); there is no field when they have been asked already.
		const asked = form.has('email');
		const email = String(form.get('email') ?? '').trim();
		const problem = nameProblem(name) ?? slugProblem(slug) ?? (email ? emailProblem(email) : null);
		if (problem) return fail(400, { reason: problem, name, slug, email });
		const status = signup === 'approval' && !admin ? 'pending' : 'active';
		const made = await createTenant(locals.user!.id, name, slug, status);
		if (!made.ok) return fail(400, { reason: made.reason, name, slug, email });
		// The team is made whatever becomes of the email: the next page says if it needs attention.
		if (email) await setEmail(locals.user!, email, url.origin);
		else if (asked) await emailDeclined(locals.user!.id);
		redirect(303, status === 'active' ? '/tenant/installations' : '/');
	}
};
