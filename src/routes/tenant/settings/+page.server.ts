import { nameProblem } from '#lib/core/tenants.ts';
import { slackWebhookProblem } from '#lib/core/evidence.ts';
import { saveTenantSettings, tenantSettings } from '#lib/server/tenants.ts';
import { sendDigestNow, setSlackWebhook, slackDigest } from '#lib/server/digest.ts';
import { forgetAiCache } from '#lib/server/plans.ts';
import { installUrl, removeInstall, slackApp, slackOn } from '#lib/server/slack.ts';
import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { say } from '#lib/text.ts';

export const load: PageServerLoad = async ({ locals }) => ({
	name: locals.tenant!.name,
	slug: locals.tenant!.slug,
	settings: await tenantSettings(locals.tenant!.id),
	slack: await slackDigest(locals.tenant!.id),
	slackApp: await slackApp(locals.tenant!.id)
});

export const actions: Actions = {
	save: async ({ locals, request }) => {
		const form = await request.formData();
		const name = String(form.get('name') ?? '');
		const problem = nameProblem(name);
		if (problem) return fail(400, { reason: problem });
		await saveTenantSettings(locals.tenant!.id, locals.user!.id, name, {
			aiEnabled: form.get('ai') === 'on',
			batchEditsDefault: form.get('batch') === 'on'
		});
		forgetAiCache(locals.tenant!.id);
		return { done: 'Saved.' };
	},

	// The daily digest to Slack (PM39): set or remove the incoming webhook.
	slack: async ({ locals, request, url }) => {
		const form = await request.formData();
		if (form.get('remove') === 'yes') {
			await setSlackWebhook(locals.tenant!.id, locals.user!.id, null, url.origin);
			return { slackDone: 'The digest is off.' };
		}
		const webhook = String(form.get('webhook') ?? '').trim();
		const problem = slackWebhookProblem(webhook);
		if (problem) return fail(400, { slackReason: say(problem) });
		await setSlackWebhook(locals.tenant!.id, locals.user!.id, webhook, url.origin);
		return { slackDone: 'Saved. The digest goes out each morning when something waits.' };
	},

	// The Slack app (PM43): add it to the team's workspace, or take it out.
	slackApp: async ({ locals, url }) => {
		if (!slackOn()) return fail(400, { appReason: 'Slack isn’t set up on this server.' });
		redirect(303, installUrl(locals.tenant!.id, locals.user!.id, url.origin), {
			external: ['https://slack.com']
		});
	},
	slackAppRemove: async ({ locals }) => {
		await removeInstall(locals.tenant!.id, locals.user!.id);
		return { appDone: 'Slack is disconnected. Nobody gets the daily message from this team now.' };
	},

	digest: async ({ locals, url }) => {
		try {
			const sent = await sendDigestNow(locals.tenant!.id, url.origin);
			return { slackDone: sent ? 'Sent.' : 'Nothing waits on anyone, so nothing was sent.' };
		} catch (e) {
			return fail(502, { slackReason: e instanceof Error ? e.message : String(e) });
		}
	}
};
