// A platform admin looking into a tenant (specs/tenants.md §6.3): needs a reason, lasts an hour,
// is read-only, and is written to the audit log where the tenant's own admins can see it.
import { change, write } from './actor.ts';
import { db } from './db.ts';
import { sayCode } from '#lib/text.ts';

export const SUPPORT_MINUTES = 60;

export async function startSupport(
	userId: string,
	tenantId: string,
	reason: string
): Promise<{ ok: true } | { ok: false; reason: string }> {
	const why = reason.trim();
	if (why.length < 5) return { ok: false, reason: sayCode('support.say_why') };
	const [t] =
		await db()`select 1 from tenant where tenant_id = ${tenantId} and status <> 'deleted' and deleted_at is null`;
	if (!t) return { ok: false, reason: sayCode('team.not_found') };
	await change(async (tx) => {
		await tx`update support_session set ended_at = now() where account_id = ${userId} and ended_at is null`;
		await tx`insert into support_session (tenant_id, account_id, reason, expires_at)
			values (${tenantId}, ${userId}, ${why}, now() + ${`${SUPPORT_MINUTES} minutes`}::interval)`;
		await tx`insert into audit_entry (tenant_id, actor_account_id, action, target, data_json)
			values (${tenantId}, ${userId}, 'support.opened', ${`tenant:${tenantId}`}, ${tx.json({ reason: why, minutes: SUPPORT_MINUTES })})`;
	});
	return { ok: true };
}

export async function endSupport(userId: string): Promise<void> {
	const ended = await write<{ tenant_id: string }[]>`
		update support_session set ended_at = now() where account_id = ${userId} and ended_at is null and expires_at > now()
		returning tenant_id`;
	for (const s of ended)
		await db()`insert into audit_entry (tenant_id, actor_account_id, action, target)
			values (${s.tenant_id}, ${userId}, 'support.ended', ${`tenant:${s.tenant_id}`})`;
}
