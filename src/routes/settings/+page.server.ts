import { formatId, parseId } from '#lib/core/ids.ts';
import { removeMember, deleteAccount } from '#lib/server/members.ts';
import { problem } from '#lib/core/problem.ts';
import { emailSetting, removeEmail, setEmail, setEmailDigest } from '#lib/server/email.ts';
import { clearSession } from '#lib/server/session.ts';
import { lastAdminProblem } from '#lib/server/users.ts';
import { batchPref } from '#lib/server/batch.ts';
import { linkUrl, setSlackDigest, slackLinks, slackOn, unlinkSlack } from '#lib/server/slack.ts';
import { error, fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { errorBody, m, sayCode } from '#lib/text.ts';

export const load: PageServerLoad = async ({ locals }) => ({
	login: locals.user!.label,
	loginEmail: locals.user!.loginEmail,
	email: await emailSetting(locals.user!.id),
	slack: await slackLinks(locals.user!.id),
	batchEdits: await batchPref(locals.user!.id),
	tenants: locals.tenants.map((t) => ({
		id: formatId('tenant', t.id),
		name: t.name,
		role: t.role,
		status: t.status
	}))
});

export const actions: Actions = {
	leave: async ({ locals, request }) => {
		const id = parseId('tenant', (await request.formData()).get('tenant'));
		if (!id) error(404, errorBody('page.not_found'));
		const res = await removeMember(id, locals.user!.id, locals.user!.id);
		return res.ok ? { done: m.settings_left_team() } : fail(400, { problem: res.problem });
	},
	// Their own address, for the daily email (PM44).
	email: async ({ locals, request, url }) => {
		const typed = String((await request.formData()).get('email') ?? '');
		const res = await setEmail(locals.user!, typed, url.origin);
		return res.ok ? { emailDone: res.done } : fail(400, { emailReason: res.reason, typed });
	},
	emailDigest: async ({ locals, request }) => {
		const on = (await request.formData()).get('on') === '1';
		await setEmailDigest(locals.user!.id, on);
		return { emailDone: on ? m.settings_email_on() : m.settings_email_off() };
	},
	emailRemove: async ({ locals }) => {
		await removeEmail(locals.user!.id);
		return { emailDone: m.settings_email_removed() };
	},
	// Their Slack account (PM43), linked by signing in with Slack.
	slackLink: async ({ locals, url }) => {
		if (!slackOn()) return fail(400, { slackReason: sayCode('slack.not_set_up') });
		redirect(303, linkUrl(locals.user!.id, url.origin), { external: ['https://slack.com'] });
	},
	slackDigest: async ({ locals, request }) => {
		const form = await request.formData();
		const on = form.get('on') === '1';
		await setSlackDigest(locals.user!.id, String(form.get('team')), on);
		return { slackDone: on ? m.settings_slack_on() : m.settings_slack_off() };
	},
	slackUnlink: async ({ locals, request }) => {
		await unlinkSlack(locals.user!.id, String((await request.formData()).get('team')));
		return { slackDone: m.settings_slack_unlinked() };
	},
	delete: async ({ locals, request, cookies }) => {
		const typed = String((await request.formData()).get('login') ?? '').trim();
		if (typed.toLowerCase() !== locals.user!.label.toLowerCase())
			return fail(400, { problem: problem('form.type_to_confirm', { text: locals.user!.label }) });
		const res = await deleteAccount(locals.user!.id, await lastAdminProblem(locals.user!.id));
		if (!res.ok) return fail(400, { problem: res.problem });
		clearSession(cookies);
		redirect(303, '/signin');
	}
};
