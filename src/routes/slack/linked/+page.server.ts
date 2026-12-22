// The end of a person's trip to Slack to link their account (PM43).
import { finishLink } from '#lib/server/slack.ts';
import { failed } from '#lib/server/ops.ts';
import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { sayCode } from '#lib/text.ts';

export const load: PageServerLoad = async ({ locals, url }) => {
	const res = await finishLink(locals.user!.id, url.searchParams, url.origin).catch(async (e) => {
		await failed('slack', { trigger: 'link' }, e);
		return {
			ok: false as const,
			reason: sayCode('slack.request_refused')
		};
	});
	if (res.ok) redirect(303, `/settings?slack=linked`);
	return { reason: res.reason, back: '/settings#slack' };
};
