import { removeMember, deleteAccount } from '#lib/server/members.ts';
import { emailProblem } from '#lib/core/email.ts';
import { emailSetting, removeEmail, setEmail, setEmailDigest } from '#lib/server/email.ts';
import { clearSession } from '#lib/server/session.ts';
import { lastAdminProblem } from '#lib/server/users.ts';
import { batchPref } from '#lib/server/batch.ts';
import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => ({
	login: locals.user!.githubLogin,
	email: await emailSetting(locals.user!.id),
	batchEdits: await batchPref(locals.user!.id),
	tenants: locals.tenants.map((t) => ({ id: t.id, name: t.name, role: t.role, status: t.status }))
});

export const actions: Actions = {
	leave: async ({ locals, request }) => {
		const id = String((await request.formData()).get('tenant'));
		const res = await removeMember(id, locals.user!.id, locals.user!.id);
		return res.ok ? { done: 'You left the team.' } : fail(400, { reason: res.reason });
	},
	// Their own address, for the daily email (PM44).
	email: async ({ locals, request, url }) => {
		const typed = String((await request.formData()).get('email') ?? '');
		const problem = emailProblem(typed);
		if (problem) return fail(400, { emailReason: problem, typed });
		const res = await setEmail(locals.user!, typed, url.origin);
		return res.ok ? { emailDone: res.done } : fail(400, { emailReason: res.reason, typed });
	},
	emailDigest: async ({ locals, request }) => {
		const on = (await request.formData()).get('on') === '1';
		await setEmailDigest(locals.user!.id, on);
		return { emailDone: `The daily email is ${on ? 'on' : 'off'}.` };
	},
	emailRemove: async ({ locals }) => {
		await removeEmail(locals.user!.id);
		return { emailDone: 'Your address is removed.' };
	},
	delete: async ({ locals, request, cookies }) => {
		const typed = String((await request.formData()).get('login') ?? '').trim();
		if (typed.toLowerCase() !== locals.user!.githubLogin.toLowerCase())
			return fail(400, { reason: 'Type your GitHub login exactly to confirm.' });
		const res = await deleteAccount(locals.user!.id, await lastAdminProblem(locals.user!.id));
		if (!res.ok) return fail(400, { reason: res.reason });
		clearSession(cookies);
		redirect(303, '/signin');
	}
};
