// Slack's interactivity endpoint (PM43): Accept and Send back. Only a request signed with the app's
// signing secret, in the last five minutes, is read. Slack wants an answer within three seconds, so the
// edit happens after the answer, and its outcome is posted back to the person.
import {
	acceptFromSlack,
	fromSlack,
	linkedPerson,
	openSendBack,
	originFor,
	reply,
	sendBackFromSlack
} from '#lib/server/slack-actions.ts';
import { failed } from '#lib/server/ops.ts';
import { waitUntil } from '@vercel/functions';
import { json, text } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

interface Payload {
	type: string;
	team?: { id: string };
	user?: { id: string; team_id?: string };
	trigger_id?: string;
	response_url?: string;
	actions?: { action_id: string; value?: string }[];
	view?: {
		callback_id?: string;
		private_metadata?: string;
		state?: { values?: Record<string, Record<string, { value?: string | null }>> };
	};
}

const later = (what: string, work: () => Promise<void>) =>
	waitUntil(work().catch((e) => failed('slack', { trigger: what }, e)));

export const POST: RequestHandler = async ({ request }) => {
	const body = await request.text();
	if (
		!fromSlack(
			body,
			request.headers.get('x-slack-request-timestamp'),
			request.headers.get('x-slack-signature')
		)
	)
		return text('Not from Slack', { status: 401 });
	let p: Payload;
	try {
		p = JSON.parse(new URLSearchParams(body).get('payload') ?? '');
	} catch {
		return text('No payload', { status: 400 });
	}
	const team = p.team?.id ?? p.user?.team_id ?? '';
	const person = p.user?.id ? await linkedPerson(team, p.user.id) : null;

	if (p.type === 'block_actions') {
		const a = p.actions?.[0];
		const respond = p.response_url ?? '';
		if (!a?.value) return text('');
		if (!person) {
			later('not linked', () =>
				reply(respond, 'Link your Slack account in your Project Magic settings first.')
			);
			return text('');
		}
		if (a.action_id === 'accept') {
			later('accept', async () =>
				reply(respond, await acceptFromSlack(person, a.value!, await originFor(team)))
			);
			return text('');
		}
		if (a.action_id === 'send_back' && p.trigger_id) {
			await openSendBack(team, p.trigger_id, a.value, respond).catch((e) =>
				failed('slack', { trigger: 'send back form' }, e)
			);
			return text('');
		}
		return text('');
	}

	if (p.type === 'view_submission' && p.view?.callback_id === 'send_back') {
		const why = p.view.state?.values?.why?.text?.value ?? '';
		if (!why.trim())
			return json({ response_action: 'errors', errors: { why: 'Say what is wrong.' } });
		let meta: { value: string; responseUrl: string };
		try {
			meta = JSON.parse(p.view.private_metadata ?? '');
		} catch {
			return text('');
		}
		if (!person) return text('');
		later('send back', async () =>
			reply(
				meta.responseUrl,
				await sendBackFromSlack(person, meta.value, why, await originFor(team))
			)
		);
		return text('');
	}
	return text('');
};
