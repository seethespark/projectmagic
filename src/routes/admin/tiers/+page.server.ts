import { parseId } from '#lib/core/ids.ts';
import { QUOTAS, QUOTA_LABEL } from '#lib/core/plans.ts';
import {
	createTier,
	moveTier,
	setFlag,
	setPrice,
	setTierQuota,
	tiersView,
	updateTier
} from '#lib/server/tiers.ts';
import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { m, sayCode } from '#lib/text.ts';

export const load: PageServerLoad = async () => ({
	view: await tiersView(),
	quotas: QUOTAS.map((q) => ({ key: q, label: QUOTA_LABEL[q] }))
});

/** The tier a form names: its formatted id, as the page wrote it. */
const tierOf = (v: FormDataEntryValue | null) => parseId('tier', v);
const noTier = () => fail(400, { reason: sayCode('tier.not_found') });

const done = (r: { ok: true } | { ok: false; reason: string }) =>
	r.ok ? { done: m.saved() } : fail(400, { reason: r.reason });

export const actions: Actions = {
	create: async ({ locals, request }) =>
		done(await createTier(locals.user!.id, String((await request.formData()).get('name') ?? ''))),
	update: async ({ locals, request }) => {
		const f = await request.formData();
		const tier = tierOf(f.get('tier'));
		if (!tier) return noTier();
		return done(
			await updateTier(
				locals.user!.id,
				tier,
				String(f.get('name') ?? ''),
				f.get('enabled') === 'on'
			)
		);
	},
	move: async ({ locals, request }) => {
		const f = await request.formData();
		const tier = tierOf(f.get('tier'));
		if (!tier) return noTier();
		await moveTier(locals.user!.id, tier, f.get('dir') === 'up' ? 'up' : 'down');
		return { done: m.saved() };
	},
	quota: async ({ locals, request }) => {
		const f = await request.formData();
		const tier = tierOf(f.get('tier'));
		if (!tier) return noTier();
		for (const q of QUOTAS) {
			const r = await setTierQuota(locals.user!.id, tier, q, String(f.get(q) ?? ''));
			if (!r.ok) return fail(400, { reason: `${QUOTA_LABEL[q]}: ${r.reason}` });
		}
		return { done: m.saved() };
	},
	price: async ({ locals, request }) => {
		const f = await request.formData();
		const tier = tierOf(f.get('tier'));
		if (!tier) return noTier();
		for (const interval of ['month', 'year'] as const) {
			const raw = String(f.get(interval) ?? '').trim();
			if (raw !== '' && !/^\d{1,7}(\.\d{1,2})?$/.test(raw))
				return fail(400, {
					reason: sayCode('tier.price_form')
				});
			await setPrice(
				locals.user!.id,
				tier,
				interval,
				raw === '' ? '' : String(Math.round(parseFloat(raw) * 100))
			);
		}
		return { done: m.saved() };
	},
	flag: async ({ locals, request }) => {
		const f = await request.formData();
		const raw = String(f.get('min') ?? '');
		const min = raw === '' ? null : parseId('tier', raw);
		if (raw !== '' && !min) return noTier();
		return done(
			await setFlag(locals.user!.id, String(f.get('flag')), f.get('enabled') === 'on', min)
		);
	}
};
