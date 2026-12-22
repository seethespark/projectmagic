import { parseId } from '#lib/core/ids.ts';
import { SIGNUP_MODES, parseSignup } from '#lib/core/tenants.ts';
import { getSignup, setSignup } from '#lib/server/platform.ts';
import { setDefaultTier, tiersView } from '#lib/server/tiers.ts';
import { alertSettings, setAlertWebhook, testAlert } from '#lib/server/alerts.ts';
import { errorText } from '#lib/core/ops.ts';
import { slackWebhookProblem } from '#lib/core/evidence.ts';
import { changeSetting, settingRows, settingsLocked } from '#lib/server/settings.ts';
import { problem as refusal } from '#lib/core/problem.ts';
import { isSettingName } from '#lib/core/settings.ts';
import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { m, say, sayCode } from '#lib/text.ts';

export const load: PageServerLoad = async () => {
	const v = await tiersView();
	return {
		signup: await getSignup(),
		modes: SIGNUP_MODES,
		tiers: v.tiers.filter((t) => t.enabled).map((t) => ({ id: t.id, name: t.name })), // tiersView's ids are formatted already
		defaultTierId: v.defaultTierId,
		alerts: await alertSettings(),
		settings: await settingRows()
	};
};

/** A preview changes nothing here (PM94). */
const locked = () => say(refusal('setting.preview'));

export const actions: Actions = {
	/** Where alerts go (PM55): a Slack incoming webhook, kept encrypted. */
	alerts: async ({ locals, request, url }) => {
		if (settingsLocked()) return fail(400, { alertsReason: locked() });
		const form = await request.formData();
		if (form.get('remove')) {
			await setAlertWebhook(null, url.origin, locals.user!.id);
			return { alertsDone: 'Alerts are off.' };
		}
		const hook = String(form.get('webhook') ?? '').trim();
		const problem = slackWebhookProblem(hook);
		if (problem) return fail(400, { alertsReason: say(problem) });
		await setAlertWebhook(hook, url.origin, locals.user!.id);
		try {
			await testAlert();
		} catch (e) {
			return fail(400, {
				alertsReason: `Saved, but Slack refused a test message: ${errorText(e, 300)}`
			});
		}
		return { alertsDone: 'Saved, and a test message was sent.' };
	},
	testAlert: async () => {
		try {
			await testAlert();
			return { alertsDone: 'Sent a test message.' };
		} catch (e) {
			return fail(400, { alertsReason: errorText(e, 300) });
		}
	},
	signup: async ({ locals, request }) => {
		if (settingsLocked()) return fail(400, { reason: locked() });
		const raw = (await request.formData()).get('signup');
		if (!SIGNUP_MODES.includes(raw as never))
			return fail(400, { reason: sayCode('form.choose_signup') });
		await setSignup(parseSignup(raw), locals.user!.id);
		return { done: m.saved() };
	},
	tier: async ({ locals, request }) => {
		if (settingsLocked()) return fail(400, { reason: locked() });
		const tier = parseId('tier', (await request.formData()).get('tier'));
		if (!tier) return fail(400, { reason: sayCode('tier.choose') });
		const r = await setDefaultTier(locals.user!.id, tier);
		return r.ok ? { done: m.saved() } : fail(400, { reason: r.reason });
	},
	/** One service setting (PM94). A secret typed here is never sent back. */
	setting: async ({ locals, request }) => {
		const form = await request.formData();
		const name = form.get('name');
		if (!isSettingName(name))
			return fail(400, { setting: '', settingReason: sayCode('setting.unknown') });
		const clear = form.has('clear');
		const r = await changeSetting(
			name,
			clear ? null : String(form.get('value') ?? ''),
			locals.user!.id
		);
		if (!r.ok) return fail(400, { setting: name, settingReason: say(r.problem) });
		return { setting: name, settingCleared: clear };
	}
};
