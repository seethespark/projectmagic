// The refresh button (spec §7.4): sync now and come back to the page.
import { pathOf } from '#lib/address.ts';
import { done } from '#lib/server/in-place.ts';
import { syncNow } from '#lib/server/sync-runner.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ locals, request, url }) => {
	await syncNow(locals.project!.id, 'refresh');
	// Back to the page the button was on, when the Referer is a well-formed URL on this site.
	let to = '/';
	try {
		const back = new URL(request.headers.get('referer') ?? '');
		if (back.origin === url.origin) to = pathOf(back);
	} catch {
		// No Referer, or not a URL: the overview.
	}
	return done(request, to);
};
