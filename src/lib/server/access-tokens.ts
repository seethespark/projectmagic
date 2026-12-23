// A person's tokens for the MCP server (PM41; specs/mcp.md §3 and §4). One reads one team. It is shown
// once, only its hash is kept, and it carries no permission of its own.
import { createHash } from 'node:crypto';
import type { TransactionSql } from 'postgres';
import { problem, type Problem } from '#lib/core/problem.ts';
import { change, write } from './actor.ts';
import { randomToken } from './crypto.ts';
import { db } from './db.ts';
import { planOf } from './plans.ts';
import { audit } from './tenants.ts';

export const TOKEN_DAYS = 90;
export const TOKENS_MOST = 5;
export const PER_MINUTE = 60;
export const PER_DAY = 2000;
const KEEP_DAYS = 90;
const PREFIX = 'pmm_';
const hash = (token: string) => createHash('sha256').update(token).digest('hex');
const isId = (id: string) => /^[0-9a-f-]{36}$/.test(id);
/** Code deploys before the migration runs: until then there are no tokens. */
export const notYet = (e: unknown) =>
	['42P01', '42703'].includes((e as { code?: string }).code ?? '');

/** Whether the team's plan has agent access. */
export const mcpAllowed = async (tenantId: string): Promise<boolean> =>
	!!(await planOf(tenantId)).flags.mcp;

export interface TokenRow {
	id: string;
	name: string;
	owner: string;
	expiresAt: string;
	lastUsed: string | null;
}

async function live(tenantId: string, userId: string | null): Promise<TokenRow[] | null> {
	const sql = db();
	try {
		return (
			await sql<
				{ id: string; name: string; owner: string; expires_at: Date; last_used: string | null }[]
			>`select t.access_token_id as id, t.name, coalesce(a.github_login, a.name) as owner,
				t.expires_at, t.last_used_on::text as last_used
			from access_token t join account a on a.account_id = t.account_id
			where t.tenant_id = ${tenantId} and t.deleted_at is null and t.expires_at > now()
				${userId ? sql`and t.account_id = ${userId}` : sql``}
			order by t.created_at`
		).map((r) => ({
			id: String(r.id),
			name: r.name,
			owner: r.owner,
			expiresAt: r.expires_at.toISOString(),
			lastUsed: r.last_used
		}));
	} catch (e) {
		if (notYet(e)) return null;
		throw e;
	}
}

/** The person's own live tokens for a team; null before the migration. */
export const myTokens = (tenantId: string, userId: string) => live(tenantId, userId);
/** Every live token of a team, for its admins. */
export const teamTokens = (tenantId: string) => live(tenantId, null);

type Made = { ok: true; token: string } | { ok: false; problem: Problem };

export async function createToken(userId: string, tenantId: string, raw: string): Promise<Made> {
	const name = raw.trim();
	if (!name || name.length > 60) return { ok: false, problem: problem('mcp.name_form') };
	if (!(await mcpAllowed(tenantId))) return { ok: false, problem: problem('mcp.off') };
	const token = PREFIX + randomToken(32);
	try {
		const made = await change(async (tx) => {
			// The membership is locked, so two at once can't both be the fifth. None: not a member.
			const [m] = await tx`select 1 from tenant_membership where tenant_id = ${tenantId}
				and account_id = ${userId} and deleted_at is null for update`;
			if (!m) return problem('mcp.no_team');
			const [{ n }] = await tx<{ n: number }[]>`select count(*)::int as n from access_token
				where tenant_id = ${tenantId} and account_id = ${userId} and deleted_at is null
				and expires_at > now()`;
			if (n >= TOKENS_MOST) return problem('mcp.too_many_tokens');
			const [t] = await tx<{ id: string }[]>`
				insert into access_token (account_id, tenant_id, name, token_hash, expires_at)
				values (${userId}, ${tenantId}, ${name}, ${hash(token)}, now() + make_interval(days => ${TOKEN_DAYS}))
				returning access_token_id as id`;
			return String(t.id);
		});
		if (typeof made !== 'string') return { ok: false, problem: made };
		await audit(tenantId, userId, 'tenant.token.created', `token:${made}`);
		return { ok: true, token };
	} catch (e) {
		if (notYet(e)) return { ok: false, problem: problem('mcp.not_ready') };
		throw e;
	}
}

/** Revokes one of the team's tokens: the person's own, or any when `owner` is null (a team admin). */
export async function revokeToken(
	tenantId: string,
	actorId: string,
	tokenId: string,
	owner: string | null
): Promise<void> {
	if (!isId(tokenId)) return;
	const sql = db();
	const gone = await write`update access_token set deleted_at = now(), name = null
		where access_token_id = ${tokenId} and tenant_id = ${tenantId} and deleted_at is null
			${owner ? sql`and account_id = ${owner}` : sql``}
		returning access_token_id`;
	if (gone.length) await audit(tenantId, actorId, 'tenant.token.revoked', `token:${tokenId}`);
}

/** Leaving a team revokes its tokens, in the transaction that ends the membership. */
export async function revokeOnLeave(
	tx: TransactionSql,
	tenantId: string,
	userId: string
): Promise<void> {
	// A savepoint, so that before the migration the person still leaves.
	await tx
		.savepoint(
			(sp) => sp`update access_token set deleted_at = now(), name = null
				where tenant_id = ${tenantId} and account_id = ${userId} and deleted_at is null`
		)
		.catch((e) => {
			if (!notYet(e)) throw e;
		});
}

export interface Bearer {
	tokenId: string;
	userId: string;
	tenantId: string;
}

/** Whose token this is, if it still works. */
export async function bearer(authorization: string | null): Promise<Bearer | null> {
	const token = authorization?.match(/^Bearer (pmm_[A-Za-z0-9_-]+)$/)?.[1];
	if (!token) return null;
	const [r] = await db()<{ id: string; account_id: string; tenant_id: string }[]>`
		select access_token_id as id, account_id, tenant_id from access_token
		where token_hash = ${hash(token)} and deleted_at is null and expires_at > now()`;
	if (!r) return null;
	await write`update access_token set last_used_on = current_date
		where access_token_id = ${r.id} and last_used_on is distinct from current_date`;
	return { tokenId: String(r.id), userId: String(r.account_id), tenantId: String(r.tenant_id) };
}

export async function overLimit(tokenId: string): Promise<boolean> {
	const [r] = await db()<{ minute: number; day: number }[]>`
		select count(*) filter (where created_at > now() - interval '1 minute')::int as minute,
			count(*)::int as day
		from access_token_request
		where access_token_id = ${tokenId} and created_at > now() - interval '1 day'`;
	return r.minute >= PER_MINUTE || r.day >= PER_DAY;
}

export async function recordRequest(
	tokenId: string,
	r: { method: string; tool: string | null; status: number; rows: number }
): Promise<void> {
	await db()`insert into access_token_request (access_token_id, method, tool, status, row_count)
		values (${tokenId}, ${r.method}, ${r.tool}, ${r.status}, ${r.rows})`;
}

/** Requests past their time go, and tokens that stopped working a while ago are marked deleted. */
export async function tidyTokens(): Promise<number> {
	try {
		const gone = await db()`delete from access_token_request
			where created_at < now() - make_interval(days => ${KEEP_DAYS})`;
		await write`update access_token set deleted_at = now(), name = null
			where deleted_at is null and expires_at < now() - make_interval(days => ${KEEP_DAYS})`;
		return gone.count;
	} catch (e) {
		if (notYet(e)) return 0;
		throw e;
	}
}
