// A person's choice to hide model-inferred statuses from their own views (PM3).
import { write } from '#lib/server/actor.ts';
import { safeBack } from '#lib/server/edit-actions.ts';
import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ locals, request }) => {
	const form = await request.formData();
	await write`update account set ai_opt_out = ${form.get('optOut') === '1'}
		where account_id = ${locals.user!.id} and deleted_at is null`;
	redirect(303, safeBack(form.get('back'), '/'));
};
