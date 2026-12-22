// Who holds which role on a project (specs/tenants.md §6, §9.2 Access page; formerly PM7's member
// list), and how a tenant decides project roles: from GitHub, or only as its admins set them.
import { BY_EMAIL_ROLES, roleOn, type AccessMode, type ProjectRole } from '#lib/core/access.ts';
import { isUuid } from '#lib/core/ids.ts';
import { change } from './actor.ts';
import { db } from './db.ts';

export type RoleSource = 'admin' | 'manual' | 'github' | 'default' | 'none';

export interface ProjectMemberRow {
	userId: string;
	login: string;
	tenantRole: 'admin' | 'member';
	/** No GitHub account (PM70): held to BY_EMAIL_MOST. */
	byEmail: boolean;
	/** Whether they may accept items, which for them is given apart from editing. */
	mayAccept: boolean;
	/** The role they effectively have, and where it comes from. */
	role: ProjectRole | 'none';
	source: RoleSource;
}

/** Every member of the tenant with their effective role on one project. */
export async function projectAccess(
	tenantId: string,
	projectId: string,
	access: AccessMode,
	defaultRole: 'none' | ProjectRole,
	emailMembers: boolean
): Promise<ProjectMemberRow[]> {
	const rows = await db()<
		{
			user_id: string;
			github_login: string;
			by_email: boolean;
			role: 'admin' | 'member';
			ms_role: ProjectRole | 'none' | null;
			ms_source: 'manual' | 'github' | null;
			may_accept: string | null;
		}[]
	>`select m.account_id as user_id, coalesce(u.github_login, u.name) as github_login, u.github_id is null as by_email, m.role, ms.role as ms_role, ms.source as ms_source,
			ms.may_accept::text as may_accept
		from tenant_membership m join account u on u.account_id = m.account_id and u.deleted_at is null
		left join project_membership ms on ms.account_id = m.account_id and ms.project_id = ${projectId} and ms.deleted_at is null
		where m.tenant_id = ${tenantId} and m.deleted_at is null order by lower(coalesce(u.github_login, u.name))`;
	return rows.map((r) => {
		const base = {
			userId: String(r.user_id),
			login: r.github_login,
			tenantRole: r.role,
			byEmail: r.by_email,
			mayAccept: r.by_email && r.may_accept === 'true'
		};
		if (r.by_email) {
			const id = base.userId;
			// can()'s own rule, so this page can't say more than they have.
			const role = roleOn(
				{ id, platformRole: 'none', disabledAt: null, byEmail: true },
				{
					tenant: {
						id: tenantId,
						status: 'active',
						role: 'member',
						access,
						defaultProjectRole: defaultRole,
						emailMembers
					},
					project: { id: projectId, tenantId, hidden: false },
					memberships: r.ms_role ? [{ userId: id, projectId, role: r.ms_role }] : []
				}
			);
			return {
				...base,
				role: role ?? ('none' as const),
				source: r.ms_role ? ('manual' as const) : ('none' as const)
			};
		}
		if (r.role === 'admin')
			return { ...base, role: 'maintainer' as const, source: 'admin' as const };
		if (r.ms_role) return { ...base, role: r.ms_role, source: r.ms_source! };
		if (access === 'managed' && defaultRole !== 'none')
			return { ...base, role: defaultRole, source: 'default' as const };
		return { ...base, role: 'none' as const, source: 'none' as const };
	});
}

export type SetResult = { ok: true } | { ok: false; reason: string };

/** An admin's override of one person's role on one project, up or down. `inherit` removes the
 * override, so the role GitHub reports (or the tenant's default) applies again. */
export async function setProjectRole(
	tenantId: string,
	actorId: string,
	projectId: string,
	userId: string,
	role: ProjectRole | 'none' | 'inherit',
	/** For someone with no GitHub account: whether they may also accept items (PM70). */
	mayAccept = false
): Promise<SetResult> {
	if (!isUuid(projectId) || !isUuid(userId))
		return { ok: false, reason: 'That person or project is not in this team.' };
	const [ok] = await db()<{ by_email: boolean }[]>`
		select u.github_id is null as by_email from project p
		join tenant_membership m on m.tenant_id = p.tenant_id and m.deleted_at is null
		join account u on u.account_id = m.account_id and u.deleted_at is null
		where p.project_id = ${projectId} and p.deleted_at is null and p.tenant_id = ${tenantId} and m.account_id = ${userId}`;
	if (!ok) return { ok: false, reason: 'That person or project is not in this team.' };
	if (ok.by_email && !['none', 'inherit', ...BY_EMAIL_ROLES].includes(role))
		return {
			ok: false,
			reason: 'Someone with no GitHub account can only be a viewer or an editor.'
		};
	if (mayAccept && !ok.by_email)
		return { ok: false, reason: 'Someone with a GitHub account can accept items as an editor.' };
	if (mayAccept && role !== 'editor')
		return { ok: false, reason: 'Only an editor can accept items.' };
	await change(async (tx) => {
		if (role === 'inherit')
			await tx`update project_membership set deleted_at = now()
				where account_id = ${userId} and project_id = ${projectId} and source = 'manual' and deleted_at is null`;
		else
			await tx`insert into project_membership (account_id, project_id, role, granted_by_account_id, source)
				values (${userId}, ${projectId}, ${role}, ${actorId}, 'manual')
				on conflict (account_id, project_id) where deleted_at is null
				do update set role = excluded.role, granted_by_account_id = excluded.granted_by_account_id,
					granted_at = now(), source = 'manual', synced_at = null`;
		if (role !== 'inherit')
			await tx`update project_membership set may_accept = ${mayAccept}
				where account_id = ${userId} and project_id = ${projectId} and deleted_at is null`;
		await tx`insert into audit_entry (tenant_id, actor_account_id, action, target, data_json)
			values (${tenantId}, ${actorId}, 'access.role', ${`project:${projectId}`}, ${tx.json({ user: userId, role, ...(ok.by_email ? { mayAccept } : {}) })})`;
	});
	return { ok: true };
}

/** How the tenant decides roles. Moving to GitHub makes every member's derived roles due; moving to
 * managed drops them, so only what admins set (and the default) applies. */
export async function setAccessMode(
	tenantId: string,
	actorId: string,
	access: AccessMode,
	defaultRole: 'none' | 'viewer' | 'editor'
): Promise<void> {
	await change(async (tx) => {
		const [before] = await tx<{ access: AccessMode; default_project_role: string }[]>`
			select access, default_project_role from tenant_setting where tenant_id = ${tenantId} and deleted_at is null`;
		await tx`insert into tenant_setting (tenant_id, access, default_project_role) values (${tenantId}, ${access}, ${defaultRole})
			on conflict (tenant_id) do update set access = excluded.access,
				default_project_role = excluded.default_project_role, deleted_at = null`;
		if (access === 'github')
			await tx`update tenant_membership set github_synced_at = null where tenant_id = ${tenantId} and deleted_at is null`;
		else
			await tx`update project_membership set deleted_at = now() where source = 'github' and deleted_at is null
				and project_id in (select project_id from project where tenant_id = ${tenantId})`;
		await tx`insert into audit_entry (tenant_id, actor_account_id, action, target, data_json)
			values (${tenantId}, ${actorId}, 'access.mode', ${`tenant:${tenantId}`},
				${tx.json({ before: before ?? null, after: { access, defaultRole } })})`;
	});
}
