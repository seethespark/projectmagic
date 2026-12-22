// Sending one email through Postmark (PM44), on its transactional stream: each is asked for by the
// person it goes to, and is theirs alone. Opens and links aren't tracked.
import { isOn, text } from './settings.ts';
import type { Email } from '#lib/core/email.ts';

const FROM = 'Project Magic <notifications@projectmagic.work>';

/** Whether this copy of Project Magic can send email at all. */
export const emailOn = () => isOn('email.on') && !!text('email.postmark_token');

/** Postmark's refusal. `address` says the address is at fault, not us: it bounced, was suppressed or
 * marked us as spam (406). A request it finds invalid (300) isn't counted: the sender may be what is
 * wrong, and then every address would be blamed. */
export class EmailRefused extends Error {
	address: boolean;
	constructor(status: number, code: number | null, message: string) {
		super(`Postmark said ${status}${code ? ` (${code})` : ''}: ${message.slice(0, 200)}`);
		this.address = code === 406;
	}
}

export async function sendEmail(to: string, email: Email, unsubscribe?: string): Promise<void> {
	const token = text('email.postmark_token');
	if (!emailOn() || !token) throw new Error('Email isn’t set up: see Admin → Settings.');
	const res = await fetch('https://api.postmarkapp.com/email', {
		method: 'POST',
		headers: {
			accept: 'application/json',
			'content-type': 'application/json',
			'x-postmark-server-token': token
		},
		body: JSON.stringify({
			From: text('email.from') ?? FROM,
			To: to,
			Subject: email.subject,
			HtmlBody: email.html,
			TextBody: email.text,
			MessageStream: 'outbound',
			TrackOpens: false,
			TrackLinks: 'None',
			Headers: unsubscribe ? [{ Name: 'List-Unsubscribe', Value: `<${unsubscribe}>` }] : []
		}),
		signal: AbortSignal.timeout(10_000)
	});
	if (res.ok) return;
	const raw = await res.text();
	let code: number | null = null;
	let message = raw;
	try {
		const j = JSON.parse(raw) as { ErrorCode?: number; Message?: string };
		code = j.ErrorCode ?? null;
		message = j.Message ?? raw;
	} catch {
		// Not JSON: a proxy's page, say. The start of it will do.
	}
	throw new EmailRefused(res.status, code, message);
}
