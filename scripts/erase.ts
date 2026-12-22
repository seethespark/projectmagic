// Erases the deleted accounts that wait for it (PM90), as the daily cron does: for when one can't wait.
// Usage: make erase   (reads DATABASE_URL from the environment or .env)
import { existsSync } from 'node:fs';
import postgres from 'postgres';

if (!process.env.DATABASE_URL && existsSync('.env')) process.loadEnvFile('.env');
const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is not set');

const sql = postgres(url, { prepare: false, max: 1, onnotice: () => {} });
try {
	await sql`select projectmagic_log.clear_lapsed_invitations()`;
	const due = await sql<{ id: string }[]>`
		select erasure_ledger_id as id from erasure_ledger where completed_at is null order by created_at`;
	for (const { id } of due) {
		const [r] = await sql`select projectmagic_log.erase_account(${id}) as scrubbed`;
		console.log(`erasure ${id}: ${JSON.stringify(r.scrubbed)}`);
	}
	console.log(due.length ? `${due.length} erased` : 'Nothing waits to be erased');
} finally {
	await sql.end();
}
