// A tenant's people (specs/tenants.md §3.3, §6.4): members and their roles, leaving and removing,
// invitations, and joining by GitHub access. A tenant always keeps an active admin; the service
// checks first so it can say why, and the database refuses every other path (001_schema.sql).
import { revokeOnLeave } from './access-tokens.ts';
import { countEvent } from './events.ts';
import { askErasure } from './erasure.ts';
import { createHash } from 'node:crypto';
import type { ProjectRole, TenantRole } from '#lib/core/access.ts';
import { isUuid } from '#lib/core/ids.ts';
import { randomToken } from './crypto.ts';
import { change, write } from './actor.ts';
import { db } from './db.ts';
import type { GitHubAccess } from './installations.ts';
import { planOf, usageOf } from './plans.ts';
import { hasRoom } from '#lib/core/plans.ts';
import { problem, type Problem } from '#lib/core/problem.ts';

const hash = (token: string) => createHash('sha256').update(token).digest('hex');

export const INVITATION_DAYS = 14;
const LAST_ADMIN = problem('team.last_admin');

const isTrigger = (e: unknown) => (e as { code?: string })?.code === '23514';

export interface MemberRow {
	userId: string;
	login: string;
	name: string | null;
	role: TenantRole;
	source: 'signup' | 'invited' | 'github';
	joinedAt: string;
	lastSeenAt: string | null;
	disabled: boolean;
	/** The address they sign in with, if they have no GitHub account (PM70). */
	email: string | null;
	/** Projects they hold an explicit role on. */
	projects: number;
}

export async function listMembers(tenantId: string): Promise<MemberRow[]> {
	const rows = await db()<
		{
			user_id: string;
			github_login: string;
			name: string | null;
			role: TenantRole;
			source: MemberRow['source'];
			joined_at: Date;
			last_seen_at: Date | null;
			disabled_at: Date | null;
			email: string | null;
			projects: number;
		}[]
	>`select m.account_id as user_id, coalesce(u.github_login, u.name) as github_login, u.login_email as email,
			case when u.github_login is null then null else u.name end as name, m.role, m.source, m.joined_at, m.last_seen_at, u.disabled_at,
			(select count(*)::int from project_membership ms join project p on p.project_id = ms.project_id and p.deleted_at is null
				where ms.account_id = m.account_id and ms.deleted_at is null and p.tenant_id = m.tenant_id and ms.role <> 'none') as projects
		from tenant_membership m join account u on u.account_id = m.account_id and u.deleted_at is null
		where m.tenant_id = ${tenantId} and m.deleted_at is null order by (m.role = 'admin') desc, lower(coalesce(u.github_login, u.name))`;
	return rows.map((r) => ({
		userId: String(r.user_id),
		login: r.github_login,
		name: r.name,
		role: r.role,
		source: r.source,
		joinedAt: r.joined_at.toISOString(),
		lastSeenAt: r.last_seen_at?.toISOString() ?? null,
		disabled: !!r.disabled_at,
		email: r.email,
		projects: r.projects
	}));
}

/** Whether somebody other than `userId` is an active admin of the tenant. */
async function otherAdmin(tenantId: string, userId: string, tx = db()): Promise<boolean> {
	const [r] = await tx<{ n: number }[]>`
		select count(*)::int as n from tenant_membership m join account u on u.account_id = m.account_id and u.deleted_at is null
		where m.tenant_id = ${tenantId} and m.deleted_at is null and m.role = 'admin' and u.disabled_at is null and m.account_id <> ${userId}`;
	return r.n > 0;
}

export type Result = { ok: true } | { ok: false; problem: Problem };

export async function setMemberRole(
	tenantId: string,
	actorId: string,
	userId: string,
	role: TenantRole
): Promise<Result> {
	if (!isUuid(userId)) return { ok: false, problem: problem('team.not_member') };
	const [m] = await db()<{ role: TenantRole }[]>`
		select role from tenant_membership where tenant_id = ${tenantId} and account_id = ${userId} and deleted_at is null`;
	if (!m) return { ok: false, problem: problem('team.not_member') };
	if (m.role === role) return { ok: true };
	const [who] = await db()<{ by_email: boolean }[]>`
		select github_id is null as by_email from account where account_id = ${userId} and deleted_at is null`;
	if (role === 'admin' && who?.by_email)
		return { ok: false, problem: problem('team.admin_needs_github') };
	if (m.role === 'admin' && !(await otherAdmin(tenantId, userId)))
		return { ok: false, problem: LAST_ADMIN };
	try {
		await change(async (tx) => {
			await tx`update tenant_membership set role = ${role}
				where tenant_id = ${tenantId} and account_id = ${userId} and deleted_at is null`;
			await tx`insert into audit_entry (tenant_id, actor_account_id, action, target, data_json)
				values (${tenantId}, ${actorId}, 'member.role', ${`user:${userId}`}, ${tx.json({ before: m.role, after: role })})`;
		});
	} catch (e) {
		if (isTrigger(e)) return { ok: false, problem: LAST_ADMIN };
		throw e;
	}
	return { ok: true };
}

/** Takes a person out of a tenant: their project roles go, and so do their pending batch edits
 * (§3.3), which pass to another author of the same project's batch if there is one, else are
 * discarded with a note in the edit log. Their edits and edit-log rows stay. */
async function leaveTenant(
	tx: ReturnType<typeof db>,
	tenantId: string,
	userId: string,
	why: 'left' | 'removed'
): Promise<void> {
	const pending = await tx<{ id: string; project_id: string; item_id: string; op: unknown }[]>`
		select e.pending_edit_id as id, e.project_id, e.item_id, e.op from pending_edit e
		join project p on p.project_id = e.project_id
		where e.account_id = ${userId} and e.deleted_at is null and p.tenant_id = ${tenantId}`;
	for (const e of pending) {
		const [next] = await tx<{ account_id: string }[]>`
			select account_id from pending_edit
			where project_id = ${e.project_id} and account_id <> ${userId} and deleted_at is null
			order by created_at limit 1`;
		if (next)
			await tx`update pending_edit set account_id = ${next.account_id} where pending_edit_id = ${e.id}`;
		else {
			await tx`update pending_edit set deleted_at = now() where pending_edit_id = ${e.id}`;
			await tx`insert into edit_attempt (project_id, account_id, item_id, op, error)
				values (${e.project_id}, null, ${e.item_id}, 'discarded', ${`Pending edit discarded: its author ${why} the team.`})`;
		}
	}
	await tx`update project_membership set deleted_at = now() where account_id = ${userId} and deleted_at is null
		and project_id in (select project_id from project where tenant_id = ${tenantId})`;
	await revokeOnLeave(tx as never, tenantId, userId);
	await tx`update tenant_membership set deleted_at = now()
		where tenant_id = ${tenantId} and account_id = ${userId} and deleted_at is null`;
	await tx`update account set current_tenant_id = null where account_id = ${userId} and current_tenant_id = ${tenantId}`;
}

/** An admin removes a member, or a member leaves (`actorId === userId`). */
export async function removeMember(
	tenantId: string,
	actorId: string,
	userId: string
): Promise<Result> {
	if (!isUuid(userId)) return { ok: false, problem: problem('team.not_member') };
	const [m] = await db()<{ role: TenantRole }[]>`
		select role from tenant_membership where tenant_id = ${tenantId} and account_id = ${userId} and deleted_at is null`;
	if (!m) return { ok: false, problem: problem('team.not_member') };
	if (m.role === 'admin' && !(await otherAdmin(tenantId, userId)))
		return { ok: false, problem: LAST_ADMIN };
	const left = actorId === userId;
	try {
		await change(async (tx) => {
			await leaveTenant(tx as never, tenantId, userId, left ? 'left' : 'removed');
			await tx`insert into audit_entry (tenant_id, actor_account_id, action, target, data_json)
				values (${tenantId}, ${actorId}, ${left ? 'member.left' : 'member.removed'}, ${`user:${userId}`}, null)`;
		});
	} catch (e) {
		if (isTrigger(e)) return { ok: false, problem: LAST_ADMIN };
		throw e;
	}
	return { ok: true };
}

// --- Invitations (§3.3) ---

export interface InvitationRow {
	id: string;
	tenantId: string;
	tenantName: string;
	/** Who it is to: a GitHub login, or an address (PM70). */
	githubLogin: string | null;
	email: string | null;
	role: TenantRole;
	projectRoles: Record<string, ProjectRole>;
	createdAt: string;
	expiresAt: string;
}

type InvRow = {
	id: string;
	tenant_id: string;
	tenant_name: string;
	github_login: string | null;
	email: string | null;
	role: TenantRole;
	project_roles_json: Record<string, ProjectRole>;
	created_at: Date;
	expires_at: Date;
};
const toInvitation = (r: InvRow): InvitationRow => ({
	id: String(r.id),
	tenantId: String(r.tenant_id),
	tenantName: r.tenant_name,
	githubLogin: r.github_login,
	email: r.email,
	role: r.role,
	projectRoles: r.project_roles_json,
	createdAt: r.created_at.toISOString(),
	expiresAt: r.expires_at.toISOString()
});
const OPEN = `i.deleted_at is null and i.accepted_at is null and i.revoked_at is null and i.expires_at > now()`;

/** The open invitations a tenant has sent. */
export async function tenantInvitations(tenantId: string): Promise<InvitationRow[]> {
	const rows = await db()<InvRow[]>`
		select i.invitation_id as id, i.tenant_id, t.name as tenant_name, i.github_login, i.email, i.role, i.project_roles_json, i.created_at, i.expires_at
		from invitation i join tenant t on t.tenant_id = i.tenant_id and t.deleted_at is null
		where i.tenant_id = ${tenantId} and ${db().unsafe(OPEN)} order by i.created_at desc`;
	return rows.map(toInvitation);
}

/** The open invitations for a person, shown at their next sign-in. */
export async function invitationsFor(who: {
	githubId: string | null;
	loginEmail: string | null;
}): Promise<InvitationRow[]> {
	const rows = await db()<InvRow[]>`
		select i.invitation_id as id, i.tenant_id, t.name as tenant_name, i.github_login, i.email, i.role, i.project_roles_json, i.created_at, i.expires_at
		from invitation i join tenant t on t.tenant_id = i.tenant_id and t.deleted_at is null
		where (i.github_id = ${who.githubId} or lower(i.email) = ${who.loginEmail?.toLowerCase() ?? null})
			and t.status <> 'deleted' and ${db().unsafe(OPEN)} order by i.created_at desc`;
	return rows.map(toInvitation);
}

export type InviteResult = { ok: true; token: string } | { ok: false; problem: Problem };

/** Invites a GitHub login, already checked against GitHub (`ghUser`). Held against the numeric id.
 * Another open invitation for the same person is replaced. */
export async function createInvitation(
	tenantId: string,
	actorId: string,
	ghUser: { id: number; login: string },
	role: TenantRole,
	projectRoles: Record<string, ProjectRole> = {}
): Promise<InviteResult> {
	const [already] = await db()`
		select 1 from tenant_membership m join account u on u.account_id = m.account_id and u.deleted_at is null
		where m.tenant_id = ${tenantId} and m.deleted_at is null and u.github_id = ${ghUser.id}`;
	if (already)
		return { ok: false, problem: problem('team.already_member', { login: ghUser.login }) };
	// At the member limit there are no new invitations; waiting ones count, so a tenant can't invite its way past it.
	const [plan, usage] = await Promise.all([planOf(tenantId), usageOf(tenantId)]);
	const [{ waiting }] = await db()<{ waiting: number }[]>`
		select count(*)::int as waiting from invitation
		where tenant_id = ${tenantId} and deleted_at is null and github_id <> ${ghUser.id} and accepted_at is null and revoked_at is null and expires_at > now()`;
	if (!hasRoom(usage.members + waiting, plan.limits.members))
		return {
			ok: false,
			problem: problem('plan.member_limit', { limit: plan.limits.members ?? 0 })
		};
	const token = randomToken(32);
	await change(async (tx) => {
		await tx`update invitation set revoked_at = now()
			where tenant_id = ${tenantId} and deleted_at is null and github_id = ${ghUser.id} and accepted_at is null and revoked_at is null`;
		await tx`insert into invitation (tenant_id, github_id, github_login, role, project_roles_json, token_hash, invited_by_account_id, expires_at)
			values (${tenantId}, ${ghUser.id}, ${ghUser.login}, ${role}, ${tx.json(projectRoles)}, ${hash(token)}, ${actorId},
				now() + ${`${INVITATION_DAYS} days`}::interval)`;
		await tx`insert into audit_entry (tenant_id, actor_account_id, action, target, data_json)
			values (${tenantId}, ${actorId}, 'invitation.sent', ${`github:${ghUser.login}`}, ${tx.json({ role })})`;
	});
	return { ok: true, token };
}

export async function revokeInvitation(
	tenantId: string,
	actorId: string,
	id: string
): Promise<boolean> {
	if (!isUuid(id)) return false;
	const [r] = await write<{ github_login: string | null }[]>`
		update invitation set revoked_at = now()
		where invitation_id = ${id} and tenant_id = ${tenantId} and deleted_at is null and accepted_at is null and revoked_at is null
		returning github_login`;
	if (!r) return false;
	await db()`insert into audit_entry (tenant_id, actor_account_id, action, target)
		values (${tenantId}, ${actorId}, 'invitation.revoked', ${r.github_login ? `github:${r.github_login}` : `invitation:${id}`})`;
	// An address is kept no longer than it is needed (PM70).
	if (!r.github_login) await write`update invitation set email = null where invitation_id = ${id}`;
	return true;
}

/** The invitation a link's token names, so a signed-in person can be told what they are accepting. */
export async function invitationByToken(
	token: string
): Promise<(InvitationRow & { githubId: string | null }) | null> {
	const [r] = await db()<(InvRow & { github_id: string | null })[]>`
		select i.invitation_id as id, i.tenant_id, t.name as tenant_name, i.github_login, i.email, i.github_id, i.role, i.project_roles_json, i.created_at, i.expires_at
		from invitation i join tenant t on t.tenant_id = i.tenant_id and t.deleted_at is null
		where i.token_hash = ${hash(token)} and t.status <> 'deleted' and ${db().unsafe(OPEN)}`;
	return r ? { ...toInvitation(r), githubId: r.github_id && String(r.github_id) } : null;
}

/** Accepts an invitation as the person it was sent to: they join with its tenant role and, under
 * managed access, its project roles. `held` says they opened the link in its email (PM70), which is
 * proof enough for someone signed in with GitHub whom the admin only knew by address. */
export async function acceptInvitation(
	user: { id: string; githubId: string | null; loginEmail?: string | null },
	invitationId: string,
	held = false
): Promise<{ ok: true; tenantId: string } | { ok: false; problem: Problem }> {
	const r = await change((tx) => acceptIn(tx as never, user, invitationId, held));
	if (r.ok) await countEvent('team.joined', 'invitation');
	return r;
}

/** The same, inside a transaction that may also be making the person (PM70). */
export async function acceptIn(
	tx: ReturnType<typeof db>,
	user: { id: string; githubId: string | null; loginEmail?: string | null },
	invitationId: string,
	held = false
): Promise<{ ok: true; tenantId: string } | { ok: false; problem: Problem }> {
	if (!isUuid(invitationId)) return { ok: false, problem: problem('invitation.gone') } as const;
	const [i] = await tx<
		{
			id: string;
			tenant_id: string;
			github_id: string | null;
			email: string | null;
			role: TenantRole;
			project_roles_json: Record<string, ProjectRole>;
			invited_by: string | null;
			email_members: boolean | null;
			access: string | null;
		}[]
	>`select i.invitation_id as id, i.tenant_id, i.github_id, i.email, i.role, i.project_roles_json,
			i.invited_by_account_id as invited_by, s.email_members, s.access
		from invitation i join tenant t on t.tenant_id = i.tenant_id and t.deleted_at is null
		left join tenant_setting s on s.tenant_id = t.tenant_id and s.deleted_at is null
		where i.invitation_id = ${invitationId} and t.status <> 'deleted' and ${tx.unsafe(OPEN)} for update of i`;
	if (!i) return { ok: false, problem: problem('invitation.gone') } as const;
	const [members] = await tx<
		{ n: number }[]
	>`select count(*)::int as n from tenant_membership where tenant_id = ${i.tenant_id} and deleted_at is null`;
	const [already] =
		await tx`select 1 from tenant_membership where tenant_id = ${i.tenant_id} and account_id = ${user.id} and deleted_at is null`;
	const limit = (await planOf(String(i.tenant_id))).limits.members;
	if (!already && !hasRoom(members.n, limit))
		return { ok: false, problem: problem('team.full') } as const;
	if (i.github_id !== null) {
		if (String(i.github_id) !== user.githubId)
			return { ok: false, problem: problem('invitation.other_github_account') } as const;
	} else if (
		!held &&
		(!i.email || !user.loginEmail || i.email.toLowerCase() !== user.loginEmail.toLowerCase())
	)
		return { ok: false, problem: problem('invitation.other_address') } as const;
	if (!user.githubId && !i.email_members)
		return {
			ok: false,
			problem: problem('team.no_email_members')
		} as const;
	await tx`insert into tenant_membership (tenant_id, account_id, role, source, invited_by_account_id)
		values (${i.tenant_id}, ${user.id}, ${i.role}, 'invited', ${i.invited_by})
		on conflict (tenant_id, account_id) where deleted_at is null do nothing`;
	// GitHub decides the roles of someone who has an account there, unless the team sets them itself.
	if (i.github_id !== null || !user.githubId || i.access === 'managed')
		for (const [projectId, role] of Object.entries(i.project_roles_json))
			if (isUuid(projectId))
				await tx`insert into project_membership (account_id, project_id, role, granted_by_account_id, source)
					select ${user.id}, p.project_id, ${role}, ${i.invited_by}, 'manual' from project p
					where p.project_id = ${projectId} and p.tenant_id = ${i.tenant_id} and p.deleted_at is null
					on conflict (account_id, project_id) where deleted_at is null do nothing`;
	await tx`update invitation set accepted_at = now() where invitation_id = ${i.id}`;
	if (i.github_id === null)
		await tx`update invitation set email = null where invitation_id = ${i.id}`;
	await tx`insert into audit_entry (tenant_id, actor_account_id, action, target, data_json)
		values (${i.tenant_id}, ${user.id}, 'member.joined', ${`user:${user.id}`}, ${tx.json({ via: 'invitation', role: i.role, ...(i.github_id === null ? { byEmail: true } : {}) })})`;
	await tx`update account set current_tenant_id = ${i.tenant_id} where account_id = ${user.id}`;
	return { ok: true, tenantId: String(i.tenant_id) } as const;
}

// --- Joining by GitHub access (§3.3) ---

/** Active tenants that admit by GitHub access, among those whose organisation installations the
 * person's token can see. A personal account's installation admits only its owner, who claimed it. */
async function admittingTenants(visible: number[]): Promise<{ id: string; name: string }[]> {
	if (!visible.length) return [];
	return db()<{ id: string; name: string }[]>`
		select distinct t.tenant_id as id, t.name from installation i
		join tenant t on t.tenant_id = i.tenant_id and t.deleted_at is null
		join tenant_setting s on s.tenant_id = t.tenant_id and s.deleted_at is null
		where i.github_installation_id in ${db()(visible)} and i.deleted_at is null
			and i.github_account_type = 'Organization' and i.removed_at is null
			and t.status = 'active' and s.join_by_github`;
}

/** Whether a stranger may sign in while sign-up is closed: they hold an invitation, or their GitHub
 * access reaches a tenant that admits by it (§3.1). */
export async function admitsStranger(githubId: string, gh: GitHubAccess): Promise<boolean> {
	if ((await invitationsFor({ githubId, loginEmail: null })).length) return true;
	return (await admittingTenants(await gh.visibleInstallationIds().catch(() => []))).length > 0;
}

/** Adds the person, as a member, to every tenant that admits by GitHub access and that they can
 * reach and are not yet in. A tenant at its member limit does not take them: `full` names those, so
 * the person can be told, and the tenant's admins see its banner (§3.3). */
export async function joinByGithub(
	userId: string,
	gh: GitHubAccess
): Promise<{ joined: string[]; full: string[] }> {
	const joined: string[] = [];
	const full: string[] = [];
	for (const t of await admittingTenants(await gh.visibleInstallationIds().catch(() => []))) {
		const [member] =
			await db()`select 1 from tenant_membership where tenant_id = ${t.id} and account_id = ${userId} and deleted_at is null`;
		if (member) continue;
		if (
			!hasRoom((await usageOf(String(t.id))).members, (await planOf(String(t.id))).limits.members)
		) {
			full.push(t.name);
			continue;
		}
		const [added] = await write`
			insert into tenant_membership (tenant_id, account_id, role, source) values (${t.id}, ${userId}, 'member', 'github')
			on conflict (tenant_id, account_id) where deleted_at is null do nothing returning account_id`;
		if (!added) continue;
		await db()`insert into audit_entry (tenant_id, actor_account_id, action, target, data_json)
			values (${t.id}, ${userId}, 'member.joined', ${`user:${userId}`}, ${db().json({ via: 'github', role: 'member' })})`;
		joined.push(String(t.id));
		await countEvent('team.joined', 'github');
	}
	return { joined, full };
}

export async function setJoinByGithub(
	tenantId: string,
	actorId: string,
	on: boolean
): Promise<void> {
	await change(async (tx) => {
		await tx`insert into tenant_setting (tenant_id, join_by_github) values (${tenantId}, ${on})
			on conflict (tenant_id) do update set join_by_github = excluded.join_by_github, deleted_at = null`;
		await tx`insert into audit_entry (tenant_id, actor_account_id, action, target, data_json)
			values (${tenantId}, ${actorId}, 'tenant.join_by_github', ${`tenant:${tenantId}`}, ${tx.json({ on })})`;
	});
}

/** A person deleting their own account (§8.4): their roles, address and links go, and their edit-log
 * rows stay, pointing at the tombstone the account becomes. Refused while they are the last admin of
 * a tenant or of the service. */
export async function deleteAccount(userId: string, why: Problem | null): Promise<Result> {
	if (why) return { ok: false, problem: why };
	if (!isUuid(userId)) return { ok: false, problem: problem('team.not_member') };
	try {
		await change(async (tx) => {
			const tenants = await tx<{ tenant_id: string }[]>`
				select tenant_id from tenant_membership where account_id = ${userId} and deleted_at is null`;
			for (const t of tenants) await leaveTenant(tx as never, String(t.tenant_id), userId, 'left');
			await tx`update project_membership set deleted_at = now() where account_id = ${userId} and deleted_at is null`;
			await tx`update account_email set deleted_at = now() where account_id = ${userId} and deleted_at is null`;
			await tx`update slack_link set deleted_at = now() where account_id = ${userId} and deleted_at is null`;
			await tx`update account set deleted_at = now(), name = 'Deleted person', github_id = null,
					github_login = null, login_email = null, refresh_token_enc = null, refresh_token_expires_at = null,
					current_tenant_id = null
				where account_id = ${userId} and deleted_at is null`;
			await askErasure(tx, userId, userId);
		});
	} catch (e) {
		if (isTrigger(e)) return { ok: false, problem: LAST_ADMIN };
		throw e;
	}
	return { ok: true };
}
