import { can, visibleProjects } from '#lib/core/access.ts';
import { verdicts } from '#lib/server/accept.ts';
import { cardLine, loadDelivery } from '#lib/server/delivery.ts';
import { loadProjectState } from '#lib/server/project-state.ts';
import { projectsFor } from '#lib/server/projects.ts';
import { summarise } from '#lib/server/summary.ts';
import { revalidate } from '#lib/server/sync-runner.ts';
import { emailDeclined, emailPrompt, setEmail } from '#lib/server/email.ts';
import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { accessCtx } from '#lib/server/tenants.ts';
import { tenantInstallations } from '#lib/server/installations.ts';
import { getSignup } from '#lib/server/platform.ts';

export const load: PageServerLoad = async ({ locals }) => {
	// Signed out: the home page, whose call to action follows the sign-up mode (PM58).
	if (!locals.user) return { landing: true as const, signup: await getSignup() };
	// Signed in but in no tenant yet: create one, or wait to be invited.
	if (!locals.tenant) redirect(303, '/welcome');
	const all = await projectsFor(locals);
	const projects = visibleProjects(locals.user, all, accessCtx(locals));
	// A support session only looks: it must not start work in the tenant.
	if (!locals.tenant?.support) await revalidate(projects.map((p) => p.id));
	const states = await Promise.all(projects.map((p) => loadProjectState(p.id)));
	const lines = await Promise.all(
		states.map((s, i) => loadDelivery(s, projects[i].id).then(cardLine, () => null))
	);
	// How many built items each project's accept setting covers (PM68): a count, linking to the list.
	const covered = await Promise.all(
		states.map((s, i) => {
			if (s.accept === 'none' || !s.items.some((x) => x.status === 'built')) return 0;
			return loadProjectState(projects[i].id, { pending: false })
				.then((saved) => verdicts(projects[i].id, saved))
				.then(
					(found) => Object.values(found).filter((v) => v.rule).length,
					() => 0
				);
		})
	);
	// Projects with a backlog first; the rest are repositories the App can see but that aren't tracked yet.
	const cards = states
		.map((s, i) => ({
			...summarise(s),
			// How the project is addressed, which is its bare name unless its tenant has two of them.
			repo: projects[i].param,
			base: `/p/${projects[i].param}`,
			canEdit:
				(!s.readOnly || !!s.taskSetup) && can(locals.user, 'edit', accessCtx(locals, projects[i])),
			canAccept: !s.readOnly && can(locals.user, 'accept', accessCtx(locals, projects[i])),
			delivery: lines[i],
			acceptable: covered[i]
		}))
		.sort((a, b) => Number(b.hasBacklog) - Number(a.hasBacklog));
	// No projects yet (PM57): say what to do next, which depends on how far the tenant has got.
	const t = locals.tenant;
	const start = cards.length
		? null
		: {
				pending: t.status === 'pending',
				admin: t.role === 'admin',
				/** The team has projects, and they can open none of them. */
				noAccess: all.length > 0,
				connected: (await tenantInstallations(t.id)).length > 0
			};
	// Asked for once there is something it could send (PM82), and not of support looking in.
	const prompt = t.support ? null : await emailPrompt(locals.user.id);
	const email = prompt?.kind === 'ask' && !cards.some((c) => c.hasBacklog) ? null : prompt;
	return {
		landing: false as const,
		cards,
		start,
		email,
		slack: t.role === 'admin' && t.status === 'active',
		now: Date.now()
	};
};

// The Overview's question (PM82). The page is public, so each checks who is asking.
export const actions: Actions = {
	email: async ({ locals, request, url }) => {
		if (!locals.user) redirect(303, '/signin');
		const typed = String((await request.formData()).get('email') ?? '');
		const res = await setEmail(locals.user, typed, url.origin);
		if (!res.ok) return fail(400, { emailReason: res.reason, typed });
		redirect(303, '/');
	},
	emailNo: async ({ locals }) => {
		if (!locals.user) redirect(303, '/signin');
		await emailDeclined(locals.user.id);
		redirect(303, '/');
	}
};
