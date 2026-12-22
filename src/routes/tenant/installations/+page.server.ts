import { formatId, parseId } from '#lib/core/ids.ts';
import { emailPrompt } from '#lib/server/email.ts';
import { slackDigest } from '#lib/server/digest.ts';
import { firstRead } from '#lib/first-read.ts';
import { audit } from '#lib/server/tenants.ts';
import { githubAccessFor } from '#lib/server/github-access.ts';
import { asApp } from '#lib/server/github-app.ts';
import { claimable, disconnect, tenantInstallations } from '#lib/server/installations.ts';
import { ReauthRequired } from '#lib/server/user-token.ts';
import { failed } from '#lib/server/ops.ts';
import { applyProjectLimit } from '#lib/server/plan-queries.ts';
import { db as database } from '#lib/server/db.ts';
import { planOf } from '#lib/server/plans.ts';
import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { m, sayCode } from '#lib/text.ts';

export const load: PageServerLoad = async ({ locals, url }) => {
	const t = locals.tenant!;
	let existing: { id: string; accountLogin: string }[] = [];
	let reauth = false;
	try {
		existing = await claimable(
			{ githubId: locals.user!.githubId ?? '' },
			githubAccessFor(locals.user!.id)
		);
	} catch (e) {
		// Their GitHub sign-in has lapsed, or GitHub is unreachable: the rest of the page still works.
		reauth = e instanceof ReauthRequired;
		if (!reauth) await failed('github access', { tenantId: t.id }, e, { step: 'claimable' });
	}
	const repos = await database()<
		{
			id: string;
			owner: string;
			repo: string;
			over_limit: boolean;
			pinned: boolean;
			last_sync_at: Date | null;
			last_error: string | null;
		}[]
	>`select project_id as id, owner, repo, over_limit, pinned, last_sync_at, last_error from project
		where tenant_id = ${t.id} and uninstalled_at is null and deleted_at is null order by over_limit, lower(owner), lower(repo)`;
	// An address given on Welcome a moment ago still needs its link opened (PM82).
	const email = t.support ? null : await emailPrompt(locals.user!.id);
	const installations = await tenantInstallations(t.id);
	return {
		projectLimit: (await planOf(t.id)).limits.projects,
		repos: repos.map((r) => ({
			id: formatId('project', r.id),
			name: `${r.owner}/${r.repo}`,
			over: r.over_limit,
			pinned: r.pinned,
			read: r.over_limit
				? null
				: firstRead({
						lastSyncAt: r.last_sync_at?.toISOString() ?? null,
						lastError: r.last_error
					})
		})),
		installations,
		email: email?.kind === 'ask' ? null : email,
		slackOff: (await slackDigest(t.id))?.connected === false,
		// Its repositories are listed one by one after connecting, so more may be coming (BUG11).
		adding: installations.some(
			(i) => i.claimedAt && Date.now() - Date.parse(i.claimedAt) < 2 * 60_000
		),
		existing,
		reauth,
		ok: url.searchParams.get('ok'),
		error: url.searchParams.get('error')
	};
};

export const actions: Actions = {
	/** Choose which repositories stay synced when there are more than the plan allows (§7.2). */
	pin: async ({ locals, request }) => {
		const f = await request.formData();
		const id = parseId('project', f.get('project'));
		if (!id) return fail(400, { reason: sayCode('project.choose') });
		await database()`update project set pinned = ${f.get('pinned') === '1'}
			where project_id = ${id} and tenant_id = ${locals.tenant!.id} and deleted_at is null`;
		await applyProjectLimit(database(), locals.tenant!.id);
		return { done: m.saved() };
	},
	disconnect: async ({ locals, request }) => {
		const t = locals.tenant!;
		const form = await request.formData();
		const id = Number(form.get('installation'));
		if (!Number.isInteger(id)) return fail(400, { reason: sayCode('installation.choose') });
		// The account is recorded in the audit entry, so the team's Audit page can say which (PM81);
		// the disconnect clears the installation's team, so it must be read first.
		const [inst] = await database()<
			{ login: string | null }[]
		>`select github_account_login as login from installation where github_installation_id = ${id} and tenant_id = ${t.id} and deleted_at is null`;
		if (!(await disconnect(t.id, id)))
			return fail(404, { reason: sayCode('installation.not_here') });
		await audit(t.id, locals.user!.id, 'installation.disconnected', `installation:${id}`, {
			account: inst?.login ?? null
		});
		let uninstalled: boolean | null = null;
		if (form.get('uninstall') === 'on') {
			const r = await asApp()
				.send('DELETE', `/app/installations/${id}`)
				.catch(() => null);
			uninstalled = !!r && r.status < 300;
		}
		return {
			done:
				uninstalled === null
					? m.installation_disconnected()
					: uninstalled
						? m.installation_disconnected_uninstalled()
						: m.installation_disconnected_kept()
		};
	}
};
