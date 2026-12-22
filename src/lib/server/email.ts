// A person's own email address (PM44): set in Settings, confirmed from a link sent to it, and used
// for nothing until then. The links in emails carry a signed token saying whose they are and for which
// address, so they work on any device and stop working when the address changes. Opening one changes
// nothing, because mail scanners open links: the page has a button.
import { createHash } from 'node:crypto';
import { say } from '#lib/text.ts';
import { SESSION_SECRET } from '$app/env/private';
import { confirmEmail, emailProblem } from '#lib/core/email.ts';
import { formatId, parseId } from '#lib/core/ids.ts';
import { sign, unsign } from './crypto.ts';
import { write } from './actor.ts';
import { db } from './db.ts';
import { failed } from './ops.ts';
import { EmailRefused, emailOn, sendEmail } from './postmark.ts';

/** Confirmations one person may have sent in a day, and how far apart: they go to an address nobody
 * has proved is theirs. */
const CONFIRMS_A_DAY = 5;
const CONFIRM_DAYS = 3;
export const REFUSED_ADDRESS =
	'Email to this address was refused: it may have bounced, or been marked as spam. Nothing more is sent to it. Give another address, or the same one once it is fixed.';

export type LinkKind = 'confirm' | 'unsubscribe';

// A key of their own, so that no link can pass for a session cookie, nor a cookie for a link.
const key = () => `${SESSION_SECRET}:email`;
const mark = (email: string) =>
	createHash('sha256').update(email.toLowerCase()).digest('base64url').slice(0, 22);

export function emailLink(
	kind: LinkKind,
	origin: string,
	userId: string,
	email: string,
	now = Date.now()
): string {
	const until = kind === 'confirm' ? Math.floor(now / 1000) + CONFIRM_DAYS * 86_400 : 0;
	return `${origin}/email/${kind}/${sign(`${kind}.${formatId('account', userId)}.${until}.${mark(email)}`, key())}`;
}

/** Whose link this is, if it is genuine, of this kind, in date, and for the address they still have. */
export async function readEmailLink(
	kind: LinkKind,
	token: string,
	now = Date.now()
): Promise<{ userId: string; login: string; email: string; done: boolean } | null> {
	const [k, who, until, of] = unsign(token, key())?.split('.') ?? [];
	const userId = parseId('account', who);
	if (k !== kind || !userId || !of) return null;
	if (Number(until) && now > Number(until) * 1000) return null;
	const [r] = await db()<
		{ email: string | null; github_login: string; confirmed: boolean; digest: boolean }[]
	>`select e.email, coalesce(u.github_login, u.name) as github_login, e.confirmed_at is not null as confirmed, e.digest
		from account_email e join account u on u.account_id = e.account_id and u.deleted_at is null
		where e.account_id = ${userId} and e.deleted_at is null and u.disabled_at is null`;
	if (!r?.email || mark(r.email) !== of) return null;
	return {
		userId,
		login: r.github_login,
		email: r.email,
		done: kind === 'confirm' ? r.confirmed : !r.digest
	};
}

export interface EmailSetting {
	email: string | null;
	confirmed: boolean;
	digest: boolean;
	problem: string | null;
}

/** For Settings: null where there is nothing to offer, as email is off.
 * With email off, someone who gave an address can still see and remove it. */
export async function emailSetting(userId: string): Promise<EmailSetting | null> {
	const [r] = await db()<
		{ email: string | null; confirmed: boolean; digest: boolean; problem: string | null }[]
	>`select email, confirmed_at is not null as confirmed, digest, problem
		from account_email where account_id = ${userId} and deleted_at is null`;
	if (!emailOn() && !r?.email) return null;
	return r ?? { email: null, confirmed: false, digest: true, problem: null };
}

export type EmailPrompt =
	{ kind: 'ask' } | { kind: 'confirm'; email: string } | { kind: 'refused'; email: string };

/** What a page says about the person's address (PM82): asks for one, once; or that the one they gave
 * isn't in use yet. Null when there is nothing to say. */
export async function emailPrompt(userId: string): Promise<EmailPrompt | null> {
	if (!emailOn()) return null;
	const [r] = await db()<
		{ email: string | null; confirmed: boolean; asked: boolean; problem: string | null }[]
	>`select email, confirmed_at is not null as confirmed, problem,
			(asked_at is not null or confirm_sent_at is not null) as asked
		from account_email where account_id = ${userId} and deleted_at is null`;
	if (!r) return { kind: 'ask' };
	if (r.email && !r.confirmed) return { kind: r.problem ? 'refused' : 'confirm', email: r.email };
	return r.email || r.asked ? null : { kind: 'ask' };
}

/** They were asked, and gave no address: don't ask again. */
export async function emailDeclined(userId: string): Promise<void> {
	await write`insert into account_email (account_id, asked_at) values (${userId}, now())
		on conflict (account_id) do update set asked_at = now(), deleted_at = null`;
}

type Result = { ok: true; done: string } | { ok: false; reason: string };

/** Sets the address and sends its confirmation, or sends that again. An address already confirmed is
 * left alone. The limit is checked and counted in the one statement, so two at once can't pass it. */
export async function setEmail(
	user: { id: string; label: string },
	raw: string,
	origin: string
): Promise<Result> {
	if (!emailOn() || !(await emailSetting(user.id)))
		return { ok: false, reason: 'Email isn’t set up here.' };
	const email = raw.trim();
	const bad = emailProblem(email);
	if (bad) return { ok: false, reason: say(bad) };
	const [had] = await db()<{ email: string | null; confirmed: boolean }[]>`
		select email, confirmed_at is not null as confirmed from account_email
		where account_id = ${user.id} and deleted_at is null`;
	if (had?.confirmed && had.email?.toLowerCase() === email.toLowerCase())
		return { ok: true, done: 'That address is already confirmed.' };
	const [claimed] = await write`
		insert into account_email as e (account_id, email, origin, confirms, confirms_from, confirm_sent_at)
		values (${user.id}, ${email}, ${origin}, 1, now(), now())
		on conflict (account_id) do update set
			email = excluded.email, origin = excluded.origin, confirmed_at = null, problem = null, digest = true,
			deleted_at = null,
			confirms = case when e.confirms_from > now() - interval '1 day' then e.confirms + 1 else 1 end,
			confirms_from = case when e.confirms_from > now() - interval '1 day' then e.confirms_from else now() end,
			confirm_sent_at = now()
		where (e.confirm_sent_at is null or e.confirm_sent_at < now() - interval '1 minute')
			and (e.confirms_from is null or e.confirms_from < now() - interval '1 day'
				or e.confirms < ${CONFIRMS_A_DAY})
		returning account_id`;
	if (!claimed)
		return {
			ok: false,
			reason: `Nothing was changed: a confirmation can be sent once a minute, and ${CONFIRMS_A_DAY} times a day. Try again later.`
		};
	try {
		await sendEmail(
			email,
			confirmEmail(user.label, emailLink('confirm', origin, user.id, email), origin)
		);
	} catch (e) {
		if (e instanceof EmailRefused && e.address) {
			await refusedAddress(user.id, email);
			return { ok: false, reason: 'Email to that address was refused. Check it, or use another.' };
		}
		await failed('email', {}, e);
		return {
			ok: false,
			reason: 'The address is saved, but the confirmation couldn’t be sent. Try again in a minute.'
		};
	}
	return { ok: true, done: `Sent. Open the link in the email to ${email} to confirm it.` };
}

/** The address can't be used: stop sending to it, and say so in Settings. */
export async function refusedAddress(userId: string, email: string): Promise<void> {
	await write`update account_email set confirmed_at = null, problem = ${REFUSED_ADDRESS}
		where account_id = ${userId} and email = ${email} and deleted_at is null`;
}

export async function removeEmail(userId: string): Promise<void> {
	await write`update account_email set email = null, confirmed_at = null, problem = null, origin = null
		where account_id = ${userId} and deleted_at is null`;
}

export async function setEmailDigest(userId: string, on: boolean): Promise<void> {
	await write`update account_email set digest = ${on} where account_id = ${userId} and deleted_at is null`;
}

/** The button on a link's page. False if the link is no longer good. */
export async function useEmailLink(kind: LinkKind, token: string): Promise<boolean> {
	const l = await readEmailLink(kind, token);
	if (!l) return false;
	// The address is checked again here, in case it changed since it was read.
	const rows =
		kind === 'confirm'
			? await write`update account_email set confirmed_at = coalesce(confirmed_at, now()), problem = null
				where account_id = ${l.userId} and email = ${l.email} and deleted_at is null returning account_id`
			: await write`update account_email set digest = false
				where account_id = ${l.userId} and email = ${l.email} and deleted_at is null returning account_id`;
	return rows.length > 0;
}
