// `/mcp` (PM41; specs/mcp.md): check the token and its limits, gather what its owner may view, and let
// core/mcp.ts answer.
import { waitUntil } from '@vercel/functions';
import { can } from '#lib/core/access.ts';
import {
	answer,
	BODY_MOST,
	knownTool,
	parseRequest,
	type Headers,
	type McpData,
	type McpProject
} from '#lib/core/mcp.ts';
import {
	bearer,
	mcpAllowed,
	notYet,
	overLimit,
	recordRequest,
	type Bearer
} from './access-tokens.ts';
import { write } from './actor.ts';
import { db } from './db.ts';
import { projectDigest } from './digest.ts';
import { countEvent } from './events.ts';
import { claimGithubRefresh, refreshGithubRoles, githubRolesDue } from './github-roles.ts';
import { failed } from './ops.ts';
import { allProjects } from './projects.ts';
import { loadProjectState } from './project-state.ts';
import { tenantsOf, type TenantInfo } from './tenants.ts';
import { ReauthRequired, userClient } from './user-token.ts';
import { sessionUser } from './users.ts';

/** How old the last good read of GitHub may be before a role from it counts for nothing here. */
export const ROLES_MOST_MS = 24 * 60 * 60_000;

export interface Reply {
	status: number;
	/** A JSON-RPC body; null for an accepted notification. */
	body?: unknown;
	/** A registered code, when the request isn't served at all. */
	code?: 'mcp.unauthorised' | 'mcp.off' | 'mcp.too_many' | 'mcp.not_ready';
}

const goodReadAt = async (tenantId: string, userId: string): Promise<number> => {
	const [r] = await db()<{ at: Date | null }[]>`
		select github_roles_read_at as at from tenant_membership
		where tenant_id = ${tenantId} and account_id = ${userId} and deleted_at is null`;
	return r?.at?.getTime() ?? 0;
};

/** How long after a read of GitHub fails before a call tries again. */
export const RETRY_AFTER_MS = 5 * 60_000;

/** Reads under way, so that calls made together share one, and when one last failed. Per instance. */
const reading = new Map<string, Promise<void>>();
const failedAt = new Map<string, number>();

function refresh(userId: string, tenantId: string, now: number): Promise<void> {
	const key = `${tenantId} ${userId}`;
	const running = reading.get(key);
	if (running) return running;
	if (now - (failedAt.get(key) ?? -Infinity) < RETRY_AFTER_MS) return Promise.resolve();
	const read = (async () => {
		try {
			// So that a page view doesn't read at the same time.
			await write`update tenant_membership set github_synced_at = now()
				where tenant_id = ${tenantId} and account_id = ${userId} and deleted_at is null`;
			await refreshGithubRoles(userClient(userId), userId, tenantId);
			failedAt.delete(key);
		} catch (e) {
			failedAt.set(key, now);
			// An expired sign-in is the person's to mend, and they are told: not a failed job.
			if (!(e instanceof ReauthRequired)) await failed('github roles', { tenantId }, e);
		} finally {
			reading.delete(key);
		}
	})();
	reading.set(key, read);
	return read;
}

/**
 * A page view keeps GitHub's roles fresh and a token does neither, so the same hourly refresh is made
 * here. Waited for when the last good read is too old. Answers whether GitHub's roles may be trusted.
 */
async function githubRolesFresh(userId: string, tenant: TenantInfo, now: number): Promise<boolean> {
	const read = await goodReadAt(tenant.id, userId);
	if (now - read <= ROLES_MOST_MS) {
		if (githubRolesDue(tenant.githubSyncedAt, now))
			waitUntil(
				claimGithubRefresh(userId, tenant.id).then((go) =>
					go ? refresh(userId, tenant.id, now) : undefined
				)
			);
		return true;
	}
	await refresh(userId, tenant.id, now);
	return now - (await goodReadAt(tenant.id, userId)) <= ROLES_MOST_MS;
}

/** The team's projects the token's owner may view now, with their states. Null: no longer a member. */
async function gather(b: Bearer, origin: string, now: number): Promise<McpData | null> {
	const tenant = (await tenantsOf(b.userId)).find((t) => t.id === b.tenantId);
	if (!tenant) return null;
	const [me] = await db()<{ github: boolean }[]>`
		select github_id is not null as github from account where account_id = ${b.userId}`;
	const fromGithub = !!me?.github && tenant.access === 'github' && tenant.status === 'active';
	const trusted = !fromGithub || (await githubRolesFresh(b.userId, tenant, now));
	// Read after the refresh, so that a role GitHub just took away is gone.
	const found = await sessionUser(b.userId);
	if (!found || found.user.disabledAt) return null;
	const all = await allProjects(tenant.id);
	// Roles GitHub gave are dropped while it can't be asked; those set by hand here still count.
	const stale = new Set(
		trusted
			? []
			: (
					await db()<{ id: string }[]>`select project_id as id from project_membership
						where account_id = ${b.userId} and source = 'github' and deleted_at is null`
				).map((r) => String(r.id))
	);
	const may = (memberships: typeof found.memberships) =>
		all.filter((p) => !p.overLimit && can(found.user, 'view', { tenant, project: p, memberships }));
	const visible = may(found.memberships.filter((m) => !stale.has(m.projectId)));
	const signInAgain = may(found.memberships)
		.filter((p) => !visible.includes(p))
		.map((p) => p.param);
	const projects: McpProject[] = [];
	for (const p of visible) {
		const s = await loadProjectState(p.id);
		const digest = await projectDigest(p, origin, now);
		projects.push({
			param: p.param,
			name: s.name,
			owner: p.owner,
			repo: p.repo,
			syncedAt: p.lastSyncAt,
			items: s.items,
			done: s.done,
			epics: s.epics,
			waiting: digest?.items ?? []
		});
	}
	return { projects, signInAgain };
}

export async function mcp(input: {
	headers: Headers;
	authorization: string | null;
	body: string;
	origin: string;
	now?: number;
}): Promise<Reply> {
	try {
		const b = await bearer(input.authorization);
		if (!b) return { status: 401, code: 'mcp.unauthorised' };
		if (!(await mcpAllowed(b.tenantId))) return { status: 403, code: 'mcp.off' };
		if (await overLimit(b.tokenId)) return { status: 429, code: 'mcp.too_many' };
		// Every answered request is recorded, and so counts towards the limits. What the caller sent
		// as a method is not kept when we don't serve it.
		const turnedAway = async (method: 'refused' | 'notification', reply: Reply) => {
			await recordRequest(b.tokenId, { method, tool: null, status: reply.status, rows: 0 });
			return reply;
		};
		if (new TextEncoder().encode(input.body).length > BODY_MOST)
			return turnedAway('refused', { status: 413, body: null });
		const parsed = parseRequest(input.headers, input.body);
		if (parsed.kind === 'notification') return turnedAway('notification', { status: 202 });
		if (parsed.kind === 'refused')
			return turnedAway('refused', { status: parsed.status, body: parsed.body });
		const needsData = parsed.method === 'tools/call' && knownTool(parsed.tool);
		const data = needsData
			? await gather(b, input.origin, input.now ?? Date.now())
			: { projects: [], signInAgain: [] };
		if (!data) return { status: 401, code: 'mcp.unauthorised' };
		const a = answer(parsed, data);
		// The record is written before the answer goes; a tool's name is kept only if it is one of ours.
		await recordRequest(b.tokenId, {
			method: parsed.method,
			tool: knownTool(parsed.tool) ? parsed.tool : null,
			status: a.status,
			rows: a.rows
		});
		if (needsData) await countEvent('mcp.called', parsed.tool as 'get_item');
		return { status: a.status, body: a.body };
	} catch (e) {
		if (notYet(e)) return { status: 503, code: 'mcp.not_ready' };
		throw e;
	}
}
