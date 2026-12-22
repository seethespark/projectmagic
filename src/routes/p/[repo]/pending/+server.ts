// Save now and Discard for batch edits (PM25).
import { isUuid } from '#lib/core/ids.ts';
import { discard } from '#lib/server/batch.ts';
import { safeBack } from '#lib/server/edit-actions.ts';
import { edits } from '#lib/server/edits.ts';
import { done } from '#lib/server/in-place.ts';
import { ReauthRequired } from '#lib/server/user-token.ts';
import type { RequestHandler } from './$types';
import { m, sayCode } from '#lib/text.ts';

export const POST: RequestHandler = async ({ locals, params, request }) => {
	const form = await request.formData();
	const back = safeBack(form.get('back'), `/p/${params.repo}`);
	let note: string;
	try {
		if (form.get('do') === 'discard') {
			const id = form.get('id');
			note =
				isUuid(id) && (await discard(locals.project!.id, id))
					? m.pending_discarded()
					: sayCode('pending.saving_now');
		} else {
			const r = await edits.savePending(locals.project!, locals.user!);
			note =
				r.detail ??
				(r.saved || r.conflicts
					? r.conflicts
						? m.pending_saved_some({ saved: r.saved, left: r.conflicts })
						: r.saved === 1
							? m.pending_saved_one()
							: m.pending_saved({ saved: r.saved })
					: m.pending_nothing());
		}
	} catch (e) {
		if (!(e instanceof ReauthRequired)) throw e;
		note = e.message;
	}
	return done(request, back, note);
};
