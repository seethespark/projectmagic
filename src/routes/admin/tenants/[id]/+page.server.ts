import { formatId, parseId } from '#lib/core/ids.ts';
import { asApp } from '#lib/server/github-app.ts';
import { auditLog, moveTenant, tenantSummary, type TenantAction } from '#lib/server/platform.ts';
import { QUOTAS, QUOTA_LABEL } from '#lib/core/plans.ts';
import { planReport } from '#lib/server/plans.ts';
import {
	setFlagOverride,
	setQuotaOverride,
	setTierOverride,
	tenantOverrides,
	tiersView
} from '#lib/server/tiers.ts';
import { startSupport } from '#lib/server/support.ts';
import { attention } from '#lib/core/ops.ts';
import { snapshot } from '#lib/server/ops-view.ts';
import { error, fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { errorBody, m, sayCode } from '#lib/text.ts';

/** The tenant the address names, as its uuid, or a 404. */
const tenantParam = (id: string) =>
	parseId('tenant', id) ?? error(404, errorBody('page.not_found'));

export const load: PageServerLoad = async ({ params }) => {
	const tenant = await tenantSummary(tenantParam(params.id));
	if (!tenant) error(404, errorBody('page.not_found'));
	const [report, overrides, view] = await Promise.all([
		planReport(tenant.id),
		tenantOverrides(tenant.id),
		tiersView()
	]);
	return {
		tenant: { ...tenant, id: formatId('tenant', tenant.id) },
		// This tenant's part of the Operations tab (PM51).
		attention: attention(await snapshot(tenant.id)),
		audit: await auditLog(tenant.id, 20),
		plan: {
			tier: report.plan.tier?.name ?? null,
			limits: QUOTAS.map((q) => ({
				key: q,
				label: QUOTA_LABEL[q],
				limit: report.plan.limits[q],
				used:
					q === 'members'
						? report.usage.members
						: q === 'projects'
							? report.usage.projects
							: report.usage.aiTokensToday
			})),
			flags: Object.entries(report.plan.flags).map(([key, on]) => ({ key, on }))
		},
		overrides: {
			...overrides,
			tierOverrideId: overrides.tierOverrideId && formatId('tier', overrides.tierOverrideId)
		},
		tiers: view.tiers.map((t) => ({ id: t.id, name: t.name })), // tiersView's ids are formatted already
		flagKeys: view.flags.map((f) => ({ key: f.key, label: f.label }))
	};
};

const ACTIONS: TenantAction[] = ['approve', 'suspend', 'restore', 'delete', 'undelete'];

export const actions: Actions = {
	/** A read-only, one-hour look at the tenant, for a stated reason the tenant's admins can read (§6.3). */
	support: async ({ locals, params, request }) => {
		const r = await startSupport(
			locals.user!.id,
			tenantParam(params.id),
			String((await request.formData()).get('reason') ?? '')
		);
		if (!r.ok) return fail(400, { reason: r.reason });
		redirect(303, '/');
	},
	move: async ({ locals, params, request }) => {
		const form = await request.formData();
		const action = String(form.get('action')) as TenantAction;
		if (!ACTIONS.includes(action)) return fail(400, { reason: sayCode('form.unknown_action') });
		const tenant = await tenantSummary(tenantParam(params.id));
		if (!tenant) error(404, errorBody('page.not_found'));
		if (action === 'delete' && String(form.get('slug') ?? '').trim() !== tenant.slug)
			return fail(400, { reason: sayCode('form.type_to_confirm', { text: tenant.slug }) });
		const r = await moveTenant(
			tenant.id,
			action,
			locals.user!.id,
			String(form.get('reason') ?? '')
		);
		if (!r.ok) return fail(400, { reason: r.reason });
		for (const id of r.detached)
			await asApp()
				.send('DELETE', `/app/installations/${id}`)
				.catch(() => null);
		return { done: m.saved() };
	},
	tier: async ({ locals, params, request }) => {
		const raw = String((await request.formData()).get('tier') ?? '');
		const tier = raw === '' ? null : parseId('tier', raw);
		if (raw !== '' && !tier) return fail(400, { reason: sayCode('tier.choose') });
		return done(await setTierOverride(locals.user!.id, tenantParam(params.id), tier));
	},
	quota: async ({ locals, params, request }) => {
		const f = await request.formData();
		return done(
			await setQuotaOverride(
				locals.user!.id,
				tenantParam(params.id),
				String(f.get('quota')),
				String(f.get('value') ?? ''),
				String(f.get('reason') ?? ''),
				String(f.get('expires') ?? '')
			)
		);
	},
	flag: async ({ locals, params, request }) => {
		const f = await request.formData();
		const state = ['on', 'off', 'remove'].includes(String(f.get('state')))
			? (String(f.get('state')) as 'on')
			: 'remove';
		return done(
			await setFlagOverride(
				locals.user!.id,
				tenantParam(params.id),
				String(f.get('flag')),
				state,
				String(f.get('reason') ?? ''),
				String(f.get('expires') ?? '')
			)
		);
	}
};

const done = (r: { ok: true } | { ok: false; reason: string }) =>
	r.ok ? { done: m.saved() } : fail(400, { reason: r.reason });
