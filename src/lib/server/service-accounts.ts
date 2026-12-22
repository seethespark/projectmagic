// The agents that may read the Insights API (PM96): an account with a name, and one token at a time.
// Made and removed by a platform admin. A token is shown once and only its hash is kept.
import { createHash } from 'node:crypto';
import { problem, type Problem } from '#lib/core/problem.ts';
import type { TransactionSql } from 'postgres';
import { change, write } from './actor.ts';
import { randomToken } from './crypto.ts';
import { db } from './db.ts';
import { audit } from './tenants.ts';

export const TOKEN_DAYS = 90;
const PREFIX = 'pmi_';
const hash = (token: string) => createHash('sha256').update(token).digest('hex');
const noTable = (e: unknown) => (e as { code?: string }).code === '42P01';

export interface AgentRow {
	id: string;
	name: string;
	expiresAt: string | null;
	lastUsed: string | null;
}

/** Null until the migration has run. */
export async function listAgents(): Promise<AgentRow[] | null> {
	try {
		return (
			await db()<
				{ id: string; name: string; expires_at: Date | null; last_used: string | null }[]
			>`select a.service_account_id as id, a.name,
				max(t.expires_at) filter (where t.expires_at > now()) as expires_at,
				max(t.last_used_on)::text as last_used
			from service_account a
			left join service_account_token t on t.service_account_id = a.service_account_id
				and t.deleted_at is null
			where a.deleted_at is null group by a.service_account_id, a.name order by a.name`
		).map((r) => ({
			id: String(r.id),
			name: r.name,
			expiresAt: r.expires_at?.toISOString() ?? null,
			lastUsed: r.last_used
		}));
	} catch (e) {
		if (noTable(e)) return null;
		throw e;
	}
}

type Made = { ok: true; token: string } | { ok: false; problem: Problem };

/** A new token. The one before it works for one more day, so that an agent can change over. */
async function newToken(tx: TransactionSql, accountId: string): Promise<string> {
	const token = PREFIX + randomToken(32);
	await tx`update service_account_token set expires_at = least(expires_at, now() + interval '1 day')
		where service_account_id = ${accountId} and deleted_at is null and expires_at > now()`;
	await tx`insert into service_account_token (service_account_id, token_hash, expires_at)
		values (${accountId}, ${hash(token)}, now() + make_interval(days => ${TOKEN_DAYS}))`;
	return token;
}

export async function createAgent(raw: string, actorId: string): Promise<Made> {
	const name = raw.trim();
	if (!/^[a-z0-9][a-z0-9-]{1,39}$/.test(name))
		return { ok: false, problem: problem('agent.name_form') };
	// The account and its token together: never an agent without one.
	const made = await change(async (tx) => {
		const [a] = await tx<{ id: string }[]>`
			insert into service_account (name, created_by_account_id) values (${name}, ${actorId})
			on conflict (lower(name)) where deleted_at is null do nothing returning service_account_id as id`;
		return a ? { id: String(a.id), token: await newToken(tx, String(a.id)) } : null;
	});
	if (!made) return { ok: false, problem: problem('agent.name_taken') };
	await audit(null, actorId, 'platform.agent.created', `agent:${made.id}`);
	return { ok: true, token: made.token };
}

const isId = (id: string) => /^[0-9a-f-]{36}$/.test(id);

const live = async (id: string) =>
	isId(id) &&
	!!(
		await db()`select 1 from service_account where service_account_id = ${id} and deleted_at is null`
	).length;

export async function renewAgent(id: string, actorId: string): Promise<Made> {
	// The agent's row is locked, so that of two renewals the second shortens the first one's token.
	const token = isId(id)
		? await change(async (tx) => {
				const [a] = await tx`select 1 from service_account
					where service_account_id = ${id} and deleted_at is null for update`;
				return a ? await newToken(tx, id) : null;
			})
		: null;
	if (!token) return { ok: false, problem: problem('agent.gone') };
	await audit(null, actorId, 'platform.agent.token', `agent:${id}`);
	return { ok: true, token };
}

/** Its tokens stop at once. The account's row and what it asked for stay. */
export async function removeAgent(id: string, actorId: string): Promise<void> {
	if (!(await live(id))) return;
	await write`update service_account_token set deleted_at = now()
		where service_account_id = ${id} and deleted_at is null`;
	await write`update service_account set deleted_at = now() where service_account_id = ${id}`;
	await audit(null, actorId, 'platform.agent.removed', `agent:${id}`);
}

/** Whose token this is, if it still works and may read insights. */
export async function agentFor(authorization: string | null): Promise<string | null> {
	const token = authorization?.match(/^Bearer (pmi_[A-Za-z0-9_-]+)$/)?.[1];
	if (!token) return null;
	const [r] = await db()<{ id: string; token_id: string }[]>`
		select a.service_account_id as id, t.service_account_token_id as token_id
		from service_account_token t join service_account a on a.service_account_id = t.service_account_id
		where t.token_hash = ${hash(token)} and t.deleted_at is null and t.expires_at > now()
			and a.deleted_at is null and 'insights.read' = any(a.permissions)`;
	if (!r) return null;
	await write`update service_account_token set last_used_on = current_date
		where service_account_token_id = ${r.token_id} and last_used_on is distinct from current_date`;
	return String(r.id);
}
