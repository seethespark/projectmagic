// A person's choice to hold their edits and save them together (PM25).
import { write } from '#lib/server/actor.ts';
import { safeBack } from '#lib/server/edit-actions.ts';
import { done } from '#lib/server/in-place.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ locals, request }) => {
	const form = await request.formData();
	await write`update account set batch_edits = ${form.get('on') === '1'}
		where account_id = ${locals.user!.id} and deleted_at is null`;
	return done(request, safeBack(form.get('back'), '/'));
};
