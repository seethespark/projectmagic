// The agents that may read the Insights API (PM96). A new token is in the answer to the form that made
// it, and nowhere else.
import { createAgent, listAgents, removeAgent, renewAgent } from '#lib/server/service-accounts.ts';
import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url }) => ({
	agents: await listAgents(),
	endpoint: `${url.origin}/insights/v1/`
});

export const actions: Actions = {
	create: async ({ request, locals }) => {
		const name = String((await request.formData()).get('name') ?? '');
		const r = await createAgent(name, locals.user!.id);
		return r.ok ? { token: r.token } : fail(400, { problem: r.problem, name });
	},
	renew: async ({ request, locals }) => {
		const r = await renewAgent(String((await request.formData()).get('id') ?? ''), locals.user!.id);
		return r.ok ? { token: r.token } : fail(400, { problem: r.problem });
	},
	remove: async ({ request, locals }) => {
		await removeAgent(String((await request.formData()).get('id') ?? ''), locals.user!.id);
	}
};
