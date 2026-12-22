// The daily digest by email (PM44): what waits on each person who confirmed an address, across every
// team they are in (`personal-digest.ts`). What needs them themselves (PM83) is sent even when no item
// waits.
import { digestEmail } from '#lib/core/email.ts';
import { write } from './actor.ts';
import { db } from './db.ts';
import { emailLink, refusedAddress } from './email.ts';
import { failed } from './ops.ts';
import { DigestReads, whatWaitsOn } from './personal-digest.ts';
import { EmailRefused, emailOn, sendEmail } from './postmark.ts';

/** How long one run may spend, as the cron has 300 s for everything. Whoever is left is first tomorrow. */
const BUDGET_MS = 60_000;
/** Failures in a row that aren't an address's fault before giving up: the token or Postmark is bad. */
const GIVE_UP = 3;

export async function sendEmailDigests(
	now = Date.now()
): Promise<{ sent: number; failed: number; left: number }> {
	const out = { sent: 0, failed: 0, left: 0 };
	if (!emailOn()) return out;
	const due = await db()<{ user_id: string; email: string; origin: string; last: string | null }[]>`
		select e.account_id as user_id, e.email, e.origin, e.digest_sent_on::text as last
		from account_email e join account u on u.account_id = e.account_id and u.deleted_at is null
		where e.deleted_at is null and e.email is not null and e.origin is not null
			and e.confirmed_at is not null and e.digest
			and u.disabled_at is null and (e.digest_sent_on is null or e.digest_sent_on < current_date)
		order by e.digest_sent_on nulls first, e.account_id`;

	const reads = new DigestReads();

	const started = Date.now();
	let bad = 0;
	for (const [n, r] of due.entries()) {
		if (bad >= GIVE_UP || Date.now() - started > BUDGET_MS) {
			out.left = due.length - n;
			break;
		}
		const userId = String(r.user_id);
		// Claimed first, so that two runs at once can't both send it, and given back if it fails.
		const [mine] = await write`
			update account_email set digest_sent_on = current_date
			where account_id = ${userId} and email = ${r.email} and confirmed_at is not null and digest
				and deleted_at is null and (digest_sent_on is null or digest_sent_on < current_date)
			returning account_id`;
		if (!mine) continue;
		try {
			const { projects, notices } = await whatWaitsOn(userId, {
				origin: r.origin,
				last: r.last,
				channel: 'email',
				reads,
				now
			});
			const unsubscribe = emailLink('unsubscribe', r.origin, userId, r.email);
			const email = digestEmail(
				projects,
				{ settings: `${r.origin}/settings#email`, unsubscribe },
				notices
			);
			if (email) {
				await sendEmail(r.email, email, { kind: 'daily_email', accountId: userId }, unsubscribe);
				out.sent++;
			}
			bad = 0;
		} catch (e) {
			out.failed++;
			if (e instanceof EmailRefused && e.address) {
				await refusedAddress(userId, r.email);
				continue;
			}
			bad++;
			await write`update account_email set digest_sent_on = ${r.last}::date where account_id = ${userId}`;
			await failed('email', { trigger: 'digest' }, e);
		}
	}
	return out;
}
