// Who may sign in (specs/tenants.md §3.1): anyone with a GitHub account while sign-up is open or
// waits for approval, and otherwise only people who already have an account row. The first
// platform admin comes from BOOTSTRAP_ADMIN_GITHUB_LOGIN, on first sign-in, while none exists.
import { countEvent } from './events.ts';
import { TOKEN_ENCRYPTION_KEY } from '$app/env/private';
import { text } from './settings.ts';
import type { Membership, User } from '#lib/core/access.ts';
import { encrypt } from './crypto.ts';
import { change, write } from './actor.ts';
import { db } from './db.ts';
import type { GitHubUser, UserTokens } from './github-app.ts';
import type { SignupMode } from '#lib/core/tenants.ts';
import { problem, type Problem } from '#lib/core/problem.ts';

export interface SessionUser extends User {
	/** Null for someone who signs in by email (PM70), with githubId. */
	githubLogin: string | null;
	githubId: string | null;
	name: string | null;
	/** The address they sign in with, if they have no GitHub account. */
	loginEmail: string | null;
	/** What to call them: their GitHub login, or their name. */
	label: string;
}

interface UserRow {
	account_id: string;
	github_id: string | null;
	github_login: string | null;
	name: string | null;
	platform_role: 'admin' | 'none';
	disabled_at: Date | null;
	login_email?: string | null;
}

const toUser = (r: UserRow): SessionUser => ({
	id: String(r.account_id),
	githubLogin: r.github_login,
	githubId: r.github_id === null ? null : String(r.github_id),
	name: r.name,
	loginEmail: r.login_email ?? null,
	label: r.github_login ?? r.name ?? 'someone',
	byEmail: r.github_id === null,
	platformRole: r.platform_role,
	disabledAt: r.disabled_at?.toISOString() ?? null
});

export async function userById(id: string): Promise<SessionUser | null> {
	const [r] = await db()<UserRow[]>`
		select account_id, github_id, github_login, name, platform_role, disabled_at, login_email
		from account where account_id = ${id} and deleted_at is null`;
	return r ? toUser(r) : null;
}

/** The signed-in user and their memberships in one round trip: every request needs both. */
export async function sessionUser(
	id: string
): Promise<{ user: SessionUser; memberships: Membership[] } | null> {
	const [r] = await db()<
		(UserRow & {
			memberships: { project_id: string; role: Membership['role']; may_accept: boolean }[];
		})[]
	>`
		select u.account_id, u.github_id, u.github_login, u.name, u.platform_role, u.disabled_at,
			u.login_email,
			coalesce(json_agg(json_build_object('project_id', m.project_id, 'role', m.role,
				'may_accept', m.may_accept))
				filter (where m.project_id is not null), '[]') as memberships
		from account u
		left join project_membership m on m.account_id = u.account_id and m.deleted_at is null
		where u.account_id = ${id} and u.deleted_at is null group by u.account_id`;
	if (!r) return null;
	return {
		user: toUser(r),
		memberships: r.memberships.map((m) => ({
			userId: String(r.account_id),
			projectId: String(m.project_id),
			role: m.role,
			mayAccept: m.may_accept
		}))
	};
}

export async function membershipsOf(userId: string): Promise<Membership[]> {
	const rows = await db()<
		{ project_id: string; role: Membership['role']; may_accept: boolean }[]
	>`select project_id, role, may_accept from project_membership
		where account_id = ${userId} and deleted_at is null`;
	return rows.map((r) => ({
		userId,
		projectId: String(r.project_id),
		role: r.role,
		mayAccept: r.may_accept
	}));
}

export type SignInResult =
	{ ok: true; user: SessionUser } | { ok: false; reason: 'not-invited' | 'disabled' };

/** After GitHub has said who they are: find their row, or make one if sign-up allows it. */
export async function signIn(
	gh: GitHubUser,
	tokens: UserTokens,
	signup: SignupMode,
	/** Asked only of a stranger while sign-up is closed: do they hold an invitation, or reach a tenant that admits them? */
	admitted: () => Promise<boolean> = async () => false
): Promise<SignInResult> {
	const sealed = tokens.refreshToken ? encrypt(tokens.refreshToken, TOKEN_ENCRYPTION_KEY) : null;
	return change(async (tx) => {
		let [row] = await tx<UserRow[]>`
			update account
			set github_login = ${gh.login}, name = ${gh.name},
				refresh_token_enc = coalesce(${sealed}, refresh_token_enc),
				refresh_token_expires_at = coalesce(${tokens.refreshExpiresAt}, refresh_token_expires_at)
			where github_id = ${gh.id} and deleted_at is null
			returning account_id, github_id, github_login, name, platform_role, disabled_at`;
		if (!row) {
			const bootstrap = text('admin.bootstrap_login')?.toLowerCase() === gh.login.toLowerCase();
			// Serialise concurrent first sign-ins, so only one bootstrap admin is made.
			await tx`lock table account in share row exclusive mode`;
			const [{ admins }] = await tx<{ admins: number }[]>`
				select count(*)::int as admins from account where platform_role = 'admin' and deleted_at is null`;
			const first = bootstrap && admins === 0;
			if (!first && signup === 'closed' && !(await admitted()))
				return { ok: false, reason: 'not-invited' } as const;
			[row] = await tx<UserRow[]>`
				insert into account (github_id, github_login, name, platform_role, refresh_token_enc, refresh_token_expires_at)
				values (${gh.id}, ${gh.login}, ${gh.name}, ${first ? 'admin' : 'none'}, ${sealed}, ${tokens.refreshExpiresAt})
				returning account_id, github_id, github_login, name, platform_role, disabled_at`;
		}
		if (row.disabled_at) return { ok: false, reason: 'disabled' } as const;
		return { ok: true, user: toUser(row) } as const;
	}).then(async (r) => {
		// A new sign-in mends a refused refresh (PM54).
		if (r.ok && sealed)
			await write`update account set refresh_error = null, refresh_error_at = null
				where account_id = ${r.user.id} and refresh_error is not null`;
		if (r.ok) await countEvent('sign_in.completed', 'github');
		return r;
	});
}

export interface UserSummary {
	id: string;
	login: string;
	name: string | null;
	platformRole: 'admin' | 'none';
	disabled: boolean;
	createdAt: string;
	tenants: { name: string; role: string }[];
}

/** Everyone who has signed in, for platform admins (§9.3): by login, with their tenants. */
export async function listUsers(search = ''): Promise<UserSummary[]> {
	const like = `%${search.trim().replace(/[\\%_]/g, '\\$&')}%`;
	const rows = await db()<
		{
			account_id: string;
			github_login: string;
			name: string | null;
			platform_role: 'admin' | 'none';
			disabled_at: Date | null;
			created_at: Date;
			tenants: { name: string; role: string }[];
		}[]
	>`select u.account_id, coalesce(u.github_login, u.name) as github_login, case when u.github_id is null then 'signs in by email' else u.name end as name, u.platform_role, u.disabled_at, u.created_at,
			coalesce(json_agg(json_build_object('name', t.name, 'role', m.role) order by t.name) filter (where t.tenant_id is not null), '[]') as tenants
		from account u
		left join tenant_membership m on m.account_id = u.account_id and m.deleted_at is null
		left join tenant t on t.tenant_id = m.tenant_id and t.status <> 'deleted' and t.deleted_at is null
		where u.deleted_at is null and (u.github_login ilike ${like} or u.name ilike ${like})
		group by u.account_id order by lower(coalesce(u.github_login, u.name)) limit 200`;
	return rows.map((r) => ({
		id: String(r.account_id),
		login: r.github_login,
		name: r.name,
		platformRole: r.platform_role,
		disabled: !!r.disabled_at,
		createdAt: r.created_at.toISOString(),
		tenants: r.tenants
	}));
}

/** Tenants the person is the only active admin of, which block disabling or deleting them. */
export async function soleAdminOf(userId: string): Promise<string[]> {
	const rows = await db()<{ name: string }[]>`
		select t.name from tenant_membership m join tenant t on t.tenant_id = m.tenant_id
		where m.account_id = ${userId} and m.role = 'admin' and m.deleted_at is null
			and t.status <> 'deleted' and t.deleted_at is null
			and not exists (
				select 1 from tenant_membership o join account ou on ou.account_id = o.account_id
				where o.tenant_id = m.tenant_id and o.role = 'admin' and o.account_id <> m.account_id
					and o.deleted_at is null and ou.disabled_at is null and ou.deleted_at is null)`;
	return rows.map((r) => r.name);
}

async function lastPlatformAdmin(userId: string): Promise<boolean> {
	const [r] = await db()<{ n: number }[]>`
		select count(*)::int as n from account
		where platform_role = 'admin' and disabled_at is null and deleted_at is null and account_id <> ${userId}`;
	const [me] = await db()<
		{ platform_role: string }[]
	>`select platform_role from account where account_id = ${userId} and deleted_at is null`;
	return me?.platform_role === 'admin' && r.n === 0;
}

/** Why a person can't be disabled or deleted (the last admin of a tenant, or of the service), or null. */
export async function lastAdminProblem(userId: string): Promise<Problem | null> {
	const sole = await soleAdminOf(userId);
	if (sole.length) return problem('team.only_admin_of', { teams: sole.join(', ') });
	if (await lastPlatformAdmin(userId)) return problem('team.only_platform_admin');
	return null;
}

export async function setUserDisabled(
	userId: string,
	actorId: string,
	disabled: boolean
): Promise<{ ok: true } | { ok: false; problem: Problem }> {
	if (disabled) {
		const why = await lastAdminProblem(userId);
		if (why) return { ok: false, problem: why };
	}
	try {
		await change(async (tx) => {
			await tx`update account set disabled_at = ${disabled ? tx`now()` : null}
				where account_id = ${userId} and deleted_at is null`;
			await tx`insert into audit_entry (tenant_id, actor_account_id, action, target)
				values (null, ${actorId}, ${disabled ? 'user.disabled' : 'user.enabled'}, ${`user:${userId}`})`;
		});
	} catch (e) {
		if ((e as { code?: string }).code === '23514')
			return { ok: false, problem: problem('team.last_admin_anywhere') };
		throw e;
	}
	return { ok: true };
}
