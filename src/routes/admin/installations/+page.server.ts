import { UNCLAIMED_STALE_DAYS } from '#lib/core/tenants.ts';
import { asApp } from '#lib/server/github-app.ts';
import { allInstallations } from '#lib/server/installations.ts';
import { audit } from '#lib/server/tenants.ts';
import { write } from '#lib/server/actor.ts';
import { db } from '#lib/server/db.ts';
import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { m, sayCode } from '#lib/text.ts';

export const load: PageServerLoad = async () => {
	const now = Date.now();
	return {
		staleDays: UNCLAIMED_STALE_DAYS,
		installations: (await allInstallations()).map((i) => ({
			...i,
			stale: !i.tenantId && now - Date.parse(i.createdAt) > UNCLAIMED_STALE_DAYS * 86_400_000
		}))
	};
};

export const actions: Actions = {
	/** Uninstalls the App from an account nobody has claimed. */
	uninstall: async ({ locals, request }) => {
		const id = Number((await request.formData()).get('installation'));
		if (!Number.isInteger(id)) return fail(400, { reason: sayCode('installation.choose') });
		const [i] = await db()<{ account_login: string }[]>`
			select github_account_login as account_login from installation
			where github_installation_id = ${id} and tenant_id is null and removed_at is null and deleted_at is null`;
		if (!i) return fail(404, { reason: sayCode('installation.claimed_or_gone') });
		const r = await asApp()
			.send('DELETE', `/app/installations/${id}`)
			.catch(() => null);
		if (!r || r.status >= 300)
			return fail(502, { reason: sayCode('installation.not_uninstalled') });
		await write`update installation set removed_at = now() where github_installation_id = ${id} and deleted_at is null`;
		await audit(null, locals.user!.id, 'installation.uninstalled', `installation:${id}`, {
			account: i.account_login
		});
		return { done: m.installation_uninstalled({ account: i.account_login }) };
	}
};
