import { visibleProjects } from '#lib/core/access.ts';
import { ask, MAX_QUESTION } from '#lib/server/ask.ts';
import { db } from '#lib/server/db.ts';
import { configured } from '#lib/server/inference.ts';
import { loadProjectState } from '#lib/server/project-state.ts';
import { projectsFor } from '#lib/server/projects.ts';
import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { accessCtx } from '#lib/server/tenants.ts';
import { aiAllowedCached } from '#lib/server/plans.ts';
import { sayCode } from '#lib/text.ts';

export const load: PageServerLoad = async ({ locals }) => ({
	available: !!configured() && !!locals.tenant && (await aiAllowedCached(locals.tenant.id)),
	max: MAX_QUESTION,
	optedOut: await optedOut(locals.user!.id)
});

async function optedOut(userId: string): Promise<boolean> {
	const [r] = await db()<{ ai_opt_out: boolean }[]>`
		select ai_opt_out from account
		where account_id = ${userId} and deleted_at is null`;
	return !!r?.ai_opt_out;
}

export const actions: Actions = {
	default: async ({ locals, request }) => {
		const question = String((await request.formData()).get('q') ?? '');
		// A support session only looks: a model is never sent a tenant's content from one.
		if (locals.tenant?.support)
			return fail(403, { question, reason: sayCode('ask.support_session') });
		if (await optedOut(locals.user!.id))
			return fail(403, { question, reason: sayCode('ask.hidden') });
		// Projects that opted out of models are never sent (`inference: false`).
		const projects = visibleProjects(locals.user, await projectsFor(locals), accessCtx(locals));
		const states = (await Promise.all(projects.map((p) => loadProjectState(p.id)))).filter(
			(s) => s.hasBacklog && s.inferenceAllowed
		);
		const result = await ask(
			locals.tenant!.id,
			locals.user!.id,
			locals.user!.label,
			question,
			states
		);
		return result.ok ? { question, ...result } : fail(400, { question, reason: result.reason });
	}
};
