// The end of a team admin's trip to Slack to add the app (PM43).
import { finishInstall } from '#lib/server/slack.ts';
import { failed } from '#lib/server/ops.ts';
import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { sayCode } from '#lib/text.ts';

export const load: PageServerLoad = async ({ locals, url }) => {
	const res = await finishInstall(locals.user!.id, url.searchParams, url.origin).catch(
		async (e) => {
			await failed('slack', { trigger: 'install' }, e);
			return {
				ok: false as const,
				reason: sayCode('slack.request_refused')
			};
		}
	);
	if (res.ok) redirect(303, `/tenant/settings?slack=added`);
	return { reason: res.reason, back: '/tenant/settings#slack' };
};
