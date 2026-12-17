// Whether Project Magic may approve this project's edits where main needs a review (PM71).
import { approveSetting, setApprove } from '#lib/server/approve-edits.ts';
import { ReauthRequired } from '#lib/server/user-token.ts';
import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => ({
	approve: await approveSetting(locals.project!.id)
});

export const actions: Actions = {
	default: async ({ locals, request }) => {
		const on = (await request.formData()).get('on') === '1';
		try {
			const res = await setApprove(locals.user!.id, locals.project!, on);
			if (!res.ok) return fail(403, { reason: res.reason });
		} catch (e) {
			if (!(e instanceof ReauthRequired)) throw e;
			return fail(401, { reason: e.message });
		}
		return { done: on ? 'Project Magic now approves these edits.' : 'Turned off.' };
	}
};
