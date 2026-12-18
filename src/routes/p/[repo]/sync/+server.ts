// The refresh button (spec §7.4): sync now and come back to the page.
import { pathOf } from '#lib/address.ts';
import { done } from '#lib/server/in-place.ts';
import { syncNow } from '#lib/server/sync-runner.ts';
import { m } from '#lib/text.ts';
import type { RequestHandler } from './$types';

/** A refresh this soon after the last sync is skipped (BUG19): any viewer can press it, and each sync
 * spends the installation's GitHub rate limit, which the whole team shares. */
export const REFRESH_GAP_MS = 60_000;

export const POST: RequestHandler = async ({ locals, request, url }) => {
	const last = locals.project!.lastSyncAt;
	const recent = !!last && Date.now() - Date.parse(last) < REFRESH_GAP_MS;
	if (!recent) await syncNow(locals.project!.id, 'refresh');
	// Back to the page the button was on, when the Referer is a well-formed URL on this site.
	let to = '/';
	try {
		const back = new URL(request.headers.get('referer') ?? '');
		if (back.origin === url.origin) to = pathOf(back);
	} catch {
		// No Referer, or not a URL: the overview.
	}
	return done(request, to, recent ? m.sync_too_soon() : null);
};
