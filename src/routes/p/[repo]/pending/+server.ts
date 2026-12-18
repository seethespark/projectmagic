// Save now and Discard for batch edits (PM25).
import { isUuid } from '#lib/core/ids.ts';
import { discard } from '#lib/server/batch.ts';
import { safeBack } from '#lib/server/edit-actions.ts';
import { edits } from '#lib/server/edits.ts';
import { done } from '#lib/server/in-place.ts';
import { ReauthRequired } from '#lib/server/user-token.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ locals, params, request }) => {
	const form = await request.formData();
	const back = safeBack(form.get('back'), `/p/${params.repo}`);
	let note: string;
	try {
		if (form.get('do') === 'discard') {
			const id = form.get('id');
			note =
				isUuid(id) && (await discard(locals.project!.id, id))
					? 'Discarded.'
					: 'That edit is being saved right now, so it can’t be discarded. Reload in a moment.';
		} else {
			const r = await edits.savePending(locals.project!, locals.user!);
			note =
				r.detail ??
				(r.saved || r.conflicts
					? `Saved ${r.saved} edit${r.saved === 1 ? '' : 's'}${r.conflicts ? `; ${r.conflicts} left pending because the item changed` : ''}.`
					: 'Nothing to save.');
		}
	} catch (e) {
		if (!(e instanceof ReauthRequired)) throw e;
		note = e.message;
	}
	return done(request, back, note);
};
