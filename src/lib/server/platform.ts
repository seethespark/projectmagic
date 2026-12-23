// Running the service (specs/tenants.md §6.3, §8): the sign-up mode, and moving a tenant between
// pending, active, suspended and deleted. Every action is written to the audit log with who, what,
// the target and the before and after.
import { isUuid } from '#lib/core/ids.ts';
import { PURGE_AFTER_DAYS, parseSignup, type SignupMode } from '#lib/core/tenants.ts';
import type { TenantStatus } from '#lib/core/access.ts';
import { change } from './actor.ts';
import { db } from './db.ts';
import { audit } from './tenants.ts';
import { sayCode } from '#lib/text.ts';
import { putSetting, stored } from './settings.ts';

export async function getSignup(): Promise<SignupMode> {
	const value = await stored('signup');
	if (value !== undefined) return parseSignup(value);
	const [r] = await db()<{ value_json: unknown }[]>`
		select value_json from platform_setting where key = 'signup'`;
	return parseSignup(r?.value_json);
}

export async function setSignup(mode: SignupMode, actorId: string): Promise<void> {
	const before = await getSignup();
	if (!(await putSetting('signup', mode, actorId)))
		await db()`
			insert into platform_setting (key, value_json, updated_by_account_id)
			values ('signup', ${db().json(mode)}, ${actorId})
			on conflict (key) do update set value_json = excluded.value_json,
				updated_by_account_id = excluded.updated_by_account_id`;
	await audit(null, actorId, 'platform.signup', 'setting:signup', { before, after: mode });
}

export interface TenantSummary {
	id: string;
	slug: string;
	name: string;
	status: TenantStatus;
	statusReason: string | null;
	createdAt: string;
	deletedAt: string | null;
	members: number;
	installations: number;
	projects: number;
}

// A deleted tenant is listed (its status says so, and it can be undeleted until the purge), so
// the tenant itself isn't filtered on deleted_at; what it counts is.
const COUNTS = `t.tenant_id, t.slug, t.name, t.status, t.status_reason, t.created_at, t.deleted_at,
	(select count(*)::int from tenant_membership m where m.tenant_id = t.tenant_id and m.deleted_at is null) as members,
	(select count(*)::int from installation i where i.tenant_id = t.tenant_id and i.removed_at is null and i.deleted_at is null) as installations,
	(select count(*)::int from project p where p.tenant_id = t.tenant_id and p.uninstalled_at is null and p.deleted_at is null) as projects`;

type CountRow = {
	tenant_id: string;
	slug: string;
	name: string;
	status: TenantStatus;
	status_reason: string | null;
	created_at: Date;
	deleted_at: Date | null;
	members: number;
	installations: number;
	projects: number;
};
const toSummary = (r: CountRow): TenantSummary => ({
	id: String(r.tenant_id),
	slug: r.slug,
	name: r.name,
	status: r.status,
	statusReason: r.status_reason,
	createdAt: r.created_at.toISOString(),
	deletedAt: r.deleted_at?.toISOString() ?? null,
	members: r.members,
	installations: r.installations,
	projects: r.projects
});

/** Metadata only: counts, never a tenant's content (§6.3). */
export async function listTenants(search = ''): Promise<TenantSummary[]> {
	const like = `%${search.trim().replace(/[\\%_]/g, '\\$&')}%`;
	const rows = await db()<CountRow[]>`
		select ${db().unsafe(COUNTS)} from tenant t
		where t.slug ilike ${like} or t.name ilike ${like}
		order by (t.status = 'pending') desc, t.created_at desc limit 200`;
	return rows.map(toSummary);
}

export async function tenantSummary(id: string): Promise<TenantSummary | null> {
	if (!isUuid(id)) return null;
	const [r] = await db()<
		CountRow[]
	>`select ${db().unsafe(COUNTS)} from tenant t where t.tenant_id = ${id}`;
	return r ? toSummary(r) : null;
}

export async function platformOverview() {
	const [c] = await db()<
		{
			pending: number;
			active: number;
			suspended: number;
			deleted: number;
			week: number;
			unclaimed: number;
			stale: number;
		}[]
	>`select
		count(*) filter (where status = 'pending')::int as pending,
		count(*) filter (where status = 'active')::int as active,
		count(*) filter (where status = 'suspended')::int as suspended,
		count(*) filter (where status = 'deleted')::int as deleted,
		count(*) filter (where created_at > now() - interval '7 days')::int as week,
		(select count(*)::int from installation where tenant_id is null and removed_at is null and deleted_at is null) as unclaimed,
		(select count(*)::int from installation where tenant_id is null and removed_at is null and deleted_at is null and created_at < now() - interval '7 days') as stale
		from tenant`;
	return c;
}

export type TenantAction = 'approve' | 'suspend' | 'restore' | 'delete' | 'undelete';

const MOVES: Record<TenantAction, { from: TenantStatus[]; to: TenantStatus }> = {
	approve: { from: ['pending'], to: 'active' },
	suspend: { from: ['active'], to: 'suspended' },
	restore: { from: ['suspended'], to: 'active' },
	delete: { from: ['pending', 'active', 'suspended'], to: 'deleted' },
	undelete: { from: ['deleted'], to: 'active' }
};

export type MoveResult = { ok: true; detached: number[] } | { ok: false; reason: string };

/** Moves a tenant to another status, as `actorId`, and records it. Deleting detaches the tenant's
 * installations and marks its projects uninstalled; the caller uninstalls the App on GitHub from
 * the returned installation ids. Undeleting is allowed until the purge (§8.4). */
export async function moveTenant(
	tenantId: string,
	action: TenantAction,
	actorId: string,
	reason: string | null = null
): Promise<MoveResult> {
	const move = MOVES[action];
	if (action === 'suspend' && !reason?.trim())
		return { ok: false, reason: sayCode('form.give_reason') };
	return change(async (tx) => {
		const [t] = await tx<{ status: TenantStatus; purged: boolean }[]>`
			select status,
				coalesce(deleted_at < now() - ${`${PURGE_AFTER_DAYS} days`}::interval, false) as purged
			from tenant where tenant_id = ${tenantId} for update`;
		if (!t) return { ok: false, reason: sayCode('team.not_found') } as const;
		if (!move.from.includes(t.status))
			return { ok: false, reason: sayCode('team.cannot_move', { status: t.status }) } as const;
		// Past the purge, its projects and people are gone: undeleting would bring back an empty team.
		if (action === 'undelete' && t.purged)
			return { ok: false, reason: sayCode('team.purged') } as const;
		await tx`update tenant set status = ${move.to},
			status_reason = ${action === 'suspend' ? reason!.trim() : null},
			deleted_at = ${action === 'delete' ? tx`now()` : null} where tenant_id = ${tenantId}`;
		let detached: number[] = [];
		if (action === 'delete') {
			detached = (
				await tx<{ github_installation_id: string }[]>`
					update installation set tenant_id = null, claimed_by_account_id = null, claimed_at = null
					where tenant_id = ${tenantId} and deleted_at is null returning github_installation_id`
			).map((r) => Number(r.github_installation_id));
			await tx`update project set uninstalled_at = coalesce(uninstalled_at, now())
				where tenant_id = ${tenantId} and deleted_at is null`;
		}
		await tx`insert into audit_entry (tenant_id, actor_account_id, action, target, data_json)
			values (${tenantId}, ${actorId}, ${`tenant.${action}`}, ${`tenant:${tenantId}`},
				${tx.json({ before: t.status, after: move.to, reason: reason?.trim() || null, detached })})`;
		return { ok: true, detached } as const;
	});
}

/** The cron's job (§8.4): a tenant deleted more than 30 days ago loses its real data (PM89). Its
 * projects, memberships, invitations, installation claims and settings are logically deleted, its
 * caches are removed, and its audit entries keep their rows with the target and data cleared. The
 * `tenant` row stays, deleted. A tenant with nothing left to purge isn't picked again. */
export async function purgeDeletedTenants(): Promise<number> {
	const due = await db()<{ tenant_id: string }[]>`
		select t.tenant_id from tenant t where t.status = 'deleted'
		and t.deleted_at < now() - ${`${PURGE_AFTER_DAYS} days`}::interval
		and (exists (select 1 from project p where p.tenant_id = t.tenant_id and p.deleted_at is null)
			or exists (select 1 from tenant_membership m where m.tenant_id = t.tenant_id and m.deleted_at is null)
			or exists (select 1 from invitation i where i.tenant_id = t.tenant_id and i.deleted_at is null)
			or exists (select 1 from installation n where n.tenant_id = t.tenant_id and n.deleted_at is null)
			or exists (select 1 from tenant_setting s where s.tenant_id = t.tenant_id and s.deleted_at is null)
			or exists (select 1 from audit_entry a where a.tenant_id = t.tenant_id
				and (a.target is not null or a.data_json is not null)))`;
	// Its messages go too (PM99), once the table is there.
	const [{ logs }] = await db()<{ logs: string | null }[]>`
		select to_regclass('communication_log')::text as logs`;
	const [{ tokens }] = await db()<{ tokens: string | null }[]>`
		select to_regclass('access_token')::text as tokens`;
	const [{ dates }] = await db()<{ dates: string | null }[]>`
		select to_regclass('cache.task_finished')::text as dates`;
	for (const { tenant_id: id } of due)
		await change(async (tx) => {
			if (logs) await tx`delete from communication_log where tenant_id = ${id}`;
			if (tokens) {
				await tx`delete from access_token_request where access_token_id in
					(select access_token_id from access_token where tenant_id = ${id})`;
				await tx`update access_token set deleted_at = coalesce(deleted_at, now()), name = null
					where tenant_id = ${id}`;
			}
			await tx`delete from cache.branch_file where project_id in (select project_id from project where tenant_id = ${id})`;
			await tx`delete from cache.branch where project_id in (select project_id from project where tenant_id = ${id})`;
			await tx`delete from cache.done_item where project_id in (select project_id from project where tenant_id = ${id})`;
			if (dates)
				await tx`delete from cache.task_finished where project_id in (select project_id from project where tenant_id = ${id})`;
			await tx`delete from cache.delivery_event where project_id in (select project_id from project where tenant_id = ${id})`;
			await tx`delete from cache.history_cursor where project_id in (select project_id from project where tenant_id = ${id})`;
			await tx`delete from cache.item_inference where project_id in (select project_id from project where tenant_id = ${id})`;
			await tx`update project_membership set deleted_at = now()
				where deleted_at is null and project_id in (select project_id from project where tenant_id = ${id})`;
			await tx`update pending_edit set deleted_at = now()
				where deleted_at is null and project_id in (select project_id from project where tenant_id = ${id})`;
			await tx`update project set deleted_at = now() where tenant_id = ${id} and deleted_at is null`;
			await tx`update tenant_membership set deleted_at = now() where tenant_id = ${id} and deleted_at is null`;
			await tx`update invitation set deleted_at = now() where tenant_id = ${id} and deleted_at is null`;
			await tx`update installation set deleted_at = now() where tenant_id = ${id} and deleted_at is null`;
			await tx`update tenant_setting set deleted_at = now() where tenant_id = ${id} and deleted_at is null`;
			await tx`update audit_entry set target = null, data_json = null where tenant_id = ${id}`;
		});
	return due.length;
}

export interface AuditRow {
	id: string;
	at: string;
	actor: string | null;
	tenant: string | null;
	action: string;
	target: string | null;
	data: unknown;
}

/**
 * Audit targets in words, for one team's page (PM81): `user:<id>` to the member's login or name
 * (a past membership still counts, so "Removed a member" says who; an erased account stays
 * blank), `project:<id>` to the project's name, `github:<login>` to the login, and
 * `installation:<github's number>` to the account the entry itself records. Only things inside
 * this team are looked up; anything else, and an emailed invitation's address, stays unlisted
 * (the key is absent, so the page leaves the target blank).
 */
export async function auditTargets(
	tenantId: string,
	rows: { target: string | null; data?: unknown }[]
): Promise<Record<string, string>> {
	const users = new Set<string>();
	const projects = new Set<string>();
	const logins = new Set<string>();
	const out: Record<string, string> = {};
	for (const r of rows) {
		const t = r.target ?? '';
		const i = t.indexOf(':');
		if (i <= 0) continue;
		const kind = t.slice(0, i);
		const id = t.slice(i + 1);
		if (kind === 'user' && isUuid(id)) users.add(id);
		else if (kind === 'project' && isUuid(id)) projects.add(id);
		else if (kind === 'github' && id) logins.add(id);
		else if (kind === 'installation' && id) {
			// The target is GitHub's installation number; the account is in the entry's data, written
			// when it was connected or disconnected. Older entries without it stay blank.
			const account =
				r.data && typeof r.data === 'object' ? (r.data as { account?: unknown }).account : null;
			if (typeof account === 'string' && account) out[`installation:${id}`] = account;
		}
	}
	for (const login of logins) out[`github:${login}`] = login;
	if (users.size) {
		const found = await db()<{ id: string; label: string }[]>`
			select a.account_id::text as id, coalesce(a.github_login, a.name) as label
			from account a
			where a.account_id = any(${[...users]}::uuid[]) and a.deleted_at is null
			and exists (
				select 1 from tenant_membership m
				where m.tenant_id = ${tenantId} and m.account_id = a.account_id
			)`;
		for (const f of found) out[`user:${f.id}`] = f.label;
	}
	if (projects.size) {
		const found = await db()<{ id: string; label: string }[]>`
			select p.project_id::text as id, coalesce(p.config_json->>'name', p.repo) as label
			from project p
			where p.tenant_id = ${tenantId} and p.project_id = any(${[...projects]}::uuid[])
			and p.deleted_at is null`;
		for (const f of found) out[`project:${f.id}`] = f.label;
	}
	return out;
}

/** Newest first; a tenant's own, or the whole service's. */
export async function auditLog(tenantId: string | null, limit = 200): Promise<AuditRow[]> {
	const rows = await db()<
		{
			id: string;
			at: Date;
			actor: string | null;
			tenant: string | null;
			action: string;
			target: string | null;
			data_json: unknown;
		}[]
	>`select a.audit_entry_id as id, a.created_at as at, coalesce(u.github_login, u.name) as actor,
			t.name as tenant, a.action, a.target, a.data_json
		from audit_entry a left join account u on u.account_id = a.actor_account_id
			left join tenant t on t.tenant_id = a.tenant_id
		where ${tenantId === null ? db()`true` : db()`a.tenant_id = ${tenantId}`}
		order by a.created_at desc, a.audit_entry_id desc limit ${limit}`;
	return rows.map((r) => ({
		id: String(r.id),
		at: r.at.toISOString(),
		actor: r.actor,
		tenant: r.tenant,
		action: r.action,
		target: r.target,
		data: r.data_json
	}));
}
