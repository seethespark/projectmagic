// Back from the provider's page: reconcile, and say how the checkout ended.
import { parseId } from '#lib/core/ids.ts';
import { finishCheckout } from '#lib/server/billing.ts';
import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals, url }) => {
	const checkout = parseId('checkout', url.searchParams.get('checkout'));
	const result = checkout ? await finishCheckout(locals.tenant!.id, checkout) : null;
	redirect(303, `/tenant/billing?result=${result ?? 'unknown'}`);
};
