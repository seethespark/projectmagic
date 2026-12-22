// Erasing deleted accounts (PM90, docs/data-design.md §7). Deleting an account clears it at once and asks
// for an erasure; the daily cron, or `make erase`, then scrubs what the tables and their logs still hold of
// the person. The database does the scrubbing (`projectmagic_log.erase_account`) and keeps the ledger.
import type { TransactionSql } from 'postgres';
import { db } from './db.ts';
import { failed, missingSchema } from './ops.ts';

/** Asks for a deleted account to be erased, in the transaction that deletes it. */
export async function askErasure(
	tx: TransactionSql,
	accountId: string,
	by: string | null
): Promise<void> {
	// A savepoint, so that before migration 002 the account is still deleted (spec.md §2).
	await tx
		.savepoint(
			(sp) =>
				sp`insert into erasure_ledger (account_id, requested_by_account_id) values (${accountId}, ${by})`
		)
		.catch((e) => {
			if (!missingSchema(e)) throw e;
		});
}

/** Erases every account that waits for it, each on its own, so one that fails doesn't hold up the rest, and
 * takes the person out of invitations that closed without them. */
export async function eraseDue(): Promise<{ erased: number; failed: number }> {
	const out = { erased: 0, failed: 0 };
	let due: { id: string }[];
	try {
		due = await db()<{ id: string }[]>`
			select erasure_ledger_id as id from erasure_ledger where completed_at is null order by created_at`;
	} catch (e) {
		if (missingSchema(e)) return out;
		throw e;
	}
	try {
		await db()`select projectmagic_log.clear_lapsed_invitations()`;
	} catch (e) {
		out.failed++;
		await failed('erasure', {}, e, { step: 'lapsed invitations' });
	}
	for (const { id } of due) {
		try {
			await db()`select projectmagic_log.erase_account(${id})`;
			out.erased++;
		} catch (e) {
			out.failed++;
			await failed('erasure', {}, e, { erasure: id });
		}
	}
	return out;
}
