import { formatId, parseId } from '#lib/core/ids.ts';
import { chooseSlug, nameProblem } from '#lib/core/tenants.ts';
import { emailProblem } from '#lib/core/email.ts';
import { db } from '#lib/server/db.ts';
import { emailDeclined, emailPrompt, setEmail } from '#lib/server/email.ts';
import { getSignup } from '#lib/server/platform.ts';
import { acceptInvitation, invitationsFor } from '#lib/server/members.ts';
import { errorBody, say, sayCode } from '#lib/text.ts';
import { createTenant, type CreateResult } from '#lib/server/tenants.ts';
import type { SessionUser } from '#lib/server/users.ts';
import { error, fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';

/** A platform admin may always create a tenant, and is never made to wait for approval. */
const canCreate = (signup: string, user: SessionUser) =>
	// A team's admin connects its GitHub account, so needs one (PM70).
	!!user.githubId && (signup !== 'closed' || user.platformRole === 'admin');

export const load: PageServerLoad = async ({ locals, url }) => {
	const signup = await getSignup();
	const admin = locals.user!.platformRole === 'admin';
	return {
		full: url.searchParams.get('full'),
		signup,
		canCreate: canCreate(signup, locals.user!),
		needsGithub: !locals.user!.githubId,
		askEmail: (await emailPrompt(locals.user!.id))?.kind === 'ask',
		waits: signup === 'approval' && !admin,
		tenants: locals.tenants.map((t) => ({ name: t.name, status: t.status })),
		invitations: (await invitationsFor(locals.user!)).map((i) => ({
			...i,
			id: formatId('invitation', i.id)
		}))
	};
};

export const actions: Actions = {
	accept: async ({ locals, request }) => {
		const id = parseId('invitation', (await request.formData()).get('invitation'));
		if (!id) error(404, errorBody('page.not_found'));
		const r = await acceptInvitation(locals.user!, id);
		if (!r.ok) return fail(400, { accept: r.problem });
		redirect(303, '/');
	},
	create: async ({ locals, request, url }) => {
		const signup = await getSignup();
		const admin = locals.user!.platformRole === 'admin';
		if (!canCreate(signup, locals.user!))
			return fail(403, {
				reason: locals.user!.githubId
					? sayCode('team.signup_closed')
					: sayCode('team.create_needs_github')
			});
		const form = await request.formData();
		const name = String(form.get('name') ?? '');
		// Optional (PM82); there is no field when they have been asked already.
		const asked = form.has('email');
		const email = String(form.get('email') ?? '').trim();
		const bad = email ? emailProblem(email) : null;
		const problem = nameProblem(name) ?? bad;
		if (problem) return fail(400, { reason: say(problem), name, email });
		const status = signup === 'approval' && !admin ? 'pending' : 'active';
		// The address is made from the name, so a valid name always works (PM81): a fallback when the
		// name gives too little or a reserved word, a suffix when the address is taken, and a retry
		// on the unique violation so two people creating at once both succeed.
		const tried = new Set<string>();
		const slugTaken = async (slug: string) => {
			if (tried.has(slug)) return true;
			const [r] =
				await db()`select 1 from tenant where slug = ${slug} and deleted_at is null limit 1`;
			if (r) tried.add(slug);
			return !!r;
		};
		const pick = async () => {
			let slug = chooseSlug(name, (s) => tried.has(s));
			while (await slugTaken(slug)) slug = chooseSlug(name, (s) => tried.has(s));
			return slug;
		};
		let slug = await pick();
		let made: CreateResult = await createTenant(locals.user!.id, name, slug, status);
		for (let i = 0; i < 5 && !made.ok && made.addressTaken; i++) {
			slug = await pick();
			made = await createTenant(locals.user!.id, name, slug, status);
		}
		if (!made.ok) return fail(400, { reason: made.reason, name, email });
		// The team is made whatever becomes of the email: the next page says if it needs attention.
		if (email) await setEmail(locals.user!, email, url.origin);
		else if (asked) await emailDeclined(locals.user!.id);
		redirect(303, status === 'active' ? '/tenant/installations' : '/');
	}
};
