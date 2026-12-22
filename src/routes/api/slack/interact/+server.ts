// Slack's interactivity endpoint (PM43): Accept and Send back, and raising an item (PM69). Only a request signed with the app's
// signing secret, in the last five minutes, is read. Slack wants an answer within three seconds, and says
// "that didn't work" without one, so nothing here waits for the database or for Slack before answering
// (BUG26): the work happens after it, and its outcome is posted back to the person.
import {
	acceptFromSlack,
	linkedPerson,
	openSendBack,
	originFor,
	refusal,
	reply,
	sendBackFromSlack
} from '#lib/server/slack-actions.ts';
import { setActor } from '#lib/server/actor.ts';
import { failed, failedAtMost } from '#lib/server/ops.ts';
import { openRaise, raiseFromSlack, tell } from '#lib/server/slack-raise.ts';
import { raiseProblem } from '#lib/core/raise.ts';
import { SHORTCUTS } from '#lib/core/slack.ts';
import type { TypeValue } from '#lib/core/meta.ts';
import { waitUntil } from '@vercel/functions';
import { json, text } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { say, sayCode } from '#lib/text.ts';

interface Payload {
	type: string;
	callback_id?: string;
	channel?: { id: string };
	message?: { text?: string; ts?: string };
	team?: { id: string };
	user?: { id: string; team_id?: string };
	trigger_id?: string;
	response_url?: string;
	actions?: { action_id: string; value?: string }[];
	view?: {
		callback_id?: string;
		private_metadata?: string;
		state?: {
			values?: Record<
				string,
				Record<string, { value?: string | null; selected_option?: { value: string } | null }>
			>;
		};
	};
}

const later = (what: string, work: () => Promise<void>) =>
	waitUntil(work().catch((e) => failed('slack', { trigger: what }, e)));

export const POST: RequestHandler = async ({ request }) => {
	const body = await request.text();
	const signature = request.headers.get('x-slack-signature');
	const why = refusal(body, request.headers.get('x-slack-request-timestamp'), signature);
	if (why) {
		// Only what claims to be Slack's, and once an hour, as anyone can send it (BUG16).
		if (signature) waitUntil(failedAtMost('slack signature', {}, why));
		return text('Not from Slack', { status: 401 });
	}
	let p: Payload;
	try {
		p = JSON.parse(new URLSearchParams(body).get('payload') ?? '');
	} catch {
		return text('No payload', { status: 400 });
	}
	const team = p.team?.id ?? p.user?.team_id ?? '';
	/** Whose press it is, which every change made for it is then logged as (PM90). */
	const who = async () => {
		const person = p.user?.id ? await linkedPerson(team, p.user.id) : null;
		setActor(person);
		return person;
	};

	if (p.type === 'block_actions') {
		const a = p.actions?.[0];
		const respond = p.response_url ?? '';
		if (!a?.value) return text('');
		if (a.action_id === 'accept')
			later('accept', async () => {
				const person = await who();
				await reply(
					respond,
					person
						? await acceptFromSlack(person, a.value!, await originFor(team))
						: sayCode('slack.not_linked')
				);
			});
		else if (a.action_id === 'send_back' && p.trigger_id)
			later('send back form', async () => {
				if (await who()) await openSendBack(team, p.trigger_id!, a.value!, respond);
				else await reply(respond, sayCode('slack.not_linked'));
			});
		return text('');
	}

	// Raise an item (PM69): from the shortcut, or from a message's menu with its text and link.
	if (
		(p.type === 'shortcut' && p.callback_id === SHORTCUTS.raise) ||
		(p.type === 'message_action' && p.callback_id === SHORTCUTS.raiseMessage)
	) {
		if (!p.trigger_id) return text('');
		const from =
			p.type === 'message_action' && p.channel?.id && p.message?.ts
				? { text: p.message.text ?? '', channel: p.channel.id, ts: p.message.ts }
				: undefined;
		later('raise form', () => openRaise(team, p.trigger_id!, who, from));
		return text('');
	}

	if (p.type === 'view_submission' && p.view?.callback_id === 'raise') {
		const v = p.view.state?.values ?? {};
		const r = {
			project: v.project?.value?.selected_option?.value ?? '',
			type: (v.type?.value?.selected_option?.value ?? '') as TypeValue,
			title: v.title?.value?.value ?? '',
			detail: v.detail?.value?.value ?? ''
		};
		const bad = raiseProblem(r.title, r.detail, r.type);
		if (bad)
			return json({
				response_action: 'errors',
				errors: {
					[bad.code.slice('raise.'.length)]: say(bad)
				}
			});
		if (!p.user) return text('');
		let link: string | null = null;
		try {
			link = (JSON.parse(p.view.private_metadata ?? '{}') as { link?: string | null }).link ?? null;
		} catch {
			// No link, then.
		}
		const slackUser = p.user.id;
		later('raise', async () => {
			const person = await who();
			await tell(
				team,
				slackUser,
				person
					? await raiseFromSlack(person, team, { ...r, link }, await originFor(team))
					: sayCode('slack.not_linked')
			);
		});
		return text('');
	}

	if (p.type === 'view_submission' && p.view?.callback_id === 'send_back') {
		const wrong = p.view.state?.values?.why?.text?.value ?? '';
		if (!wrong.trim())
			return json({ response_action: 'errors', errors: { why: sayCode('slack.say_why') } });
		let meta: { value: string; responseUrl: string };
		try {
			meta = JSON.parse(p.view.private_metadata ?? '');
		} catch {
			return text('');
		}
		later('send back', async () => {
			const person = await who();
			await reply(
				meta.responseUrl,
				person
					? await sendBackFromSlack(person, meta.value, wrong, await originFor(team))
					: sayCode('slack.not_linked')
			);
		});
		return text('');
	}
	return text('');
};
