// Takes a submission from the feedback dialog, which can be opened from any page (PM35).
import { readFeedback } from '#lib/core/feedback.ts';
import { submitFeedback } from '#lib/server/feedback.ts';
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { errorBody, say } from '#lib/text.ts';

export const POST: RequestHandler = async ({ locals, request }) => {
	if (!locals.user) error(401, errorBody('feedback.sign_in'));
	const f = readFeedback(await request.json().catch(() => ({})));
	if ('error' in f) error(400, { message: say(f.error), code: f.error.code });
	const r = await submitFeedback(locals.user.id, locals.tenant?.id ?? null, f);
	if (!r.ok) error(429, errorBody('feedback.too_many'));
	return json({ sent: true });
};
