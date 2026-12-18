// Who may do what (specs/tenants.md §6.4). One pure function decides; every route and server
// action calls it, and none checks roles inline. GitHub still has the last word on writes: edits
// use the user's own token, so this can never grant more than GitHub does.
//
// Three layers, each a short ordered list: the platform (running the service), a tenant (a team),
// and a project (one repository). Being a platform admin grants nothing inside a tenant.

export const PROJECT_ROLES = ['viewer', 'editor', 'maintainer'] as const;
export type ProjectRole = (typeof PROJECT_ROLES)[number];

export const TENANT_ROLES = ['member', 'admin'] as const;
export type TenantRole = (typeof TENANT_ROLES)[number];

export type TenantStatus = 'pending' | 'active' | 'suspended' | 'deleted';

export interface User {
	id: string;
	platformRole: 'admin' | 'none';
	disabledAt: string | null;
	/** Signs in by email, with no GitHub account (PM70): see BY_EMAIL_MOST. */
	byEmail?: boolean;
}

export interface Project {
	id: string;
	hidden: boolean;
	tenantId: string;
}

export interface Membership {
	userId: string;
	projectId: string;
	/** `none` is a manual override that removes access derived from GitHub or the tenant's default. */
	role: ProjectRole | 'none';
	/** An admin let them accept items (PM70); read only for someone with no GitHub account. */
	mayAccept?: boolean;
}

/** How a tenant's project roles are decided (§6). */
export type AccessMode = 'github' | 'managed';

/** The tenant a request is made in, and what the user is to it. */
export interface TenantContext {
	id: string;
	status: TenantStatus;
	/** The user's role in the tenant, or null if they aren't a member. */
	role: TenantRole | null;
	/** A platform admin's read-only support session on this tenant (§6.3). */
	support?: boolean;
	/** With managed access, the role on a project nobody set a role on (§6.2). */
	defaultProjectRole?: 'none' | ProjectRole;
	access?: AccessMode;
	/** Whether the tenant takes members with no GitHub account (PM70). */
	emailMembers?: boolean;
}

export interface Ctx {
	tenant: TenantContext | null;
	project?: Project | null;
	memberships: Membership[];
}

/** The most a member with no GitHub account can be on a project (PM70). GitHub's own permission is
 * a second limit on everyone else; for them the role here is the only one, so it is held down here,
 * whatever a row says. They are never a tenant's admin either. */
export const BY_EMAIL_MOST: ProjectRole = 'editor';

export const BY_EMAIL_ROLES: readonly ProjectRole[] = PROJECT_ROLES.slice(
	0,
	PROJECT_ROLES.indexOf(BY_EMAIL_MOST) + 1
);

/** What a project role allows, each role including the one before it. */
export const PROJECT_ACTIONS = {
	/** The overview card, backlog, plan, branches and docs. */
	view: 'viewer',
	/** Edit the backlog and bugs (§10). */
	edit: 'editor',
	/** Edit the plan and documents, which can steer agents (PM70). */
	'edit-files': 'editor',
	/** Accept a built item (PM10). */
	accept: 'editor',
	/** Merge the edit PR with the Merge button. */
	merge: 'maintainer',
	hide: 'maintainer',
	'manage-members': 'maintainer'
} as const satisfies Record<string, ProjectRole>;
export type ProjectAction = keyof typeof PROJECT_ACTIONS;

/** What a tenant role allows. The Slack app (PM43) asks `tenant.settings` and `tenant.view` of the team
 * named in a trip's signed state, not the session's (`server/slack.ts`). */
export const TENANT_ACTIONS = {
	'tenant.view': 'member',
	'tenant.members': 'admin',
	'tenant.installations': 'admin',
	'tenant.settings': 'admin',
	'tenant.billing': 'admin',
	'tenant.audit': 'admin',
	'tenant.delete': 'admin'
} as const satisfies Record<string, TenantRole>;
export type TenantAction = keyof typeof TENANT_ACTIONS;

/** What only a platform admin may do. */
export const PLATFORM_ACTIONS = [
	'platform.tenants',
	'platform.users',
	'platform.tiers',
	'platform.settings',
	'platform.support'
] as const;
export type PlatformAction = (typeof PLATFORM_ACTIONS)[number];

export type Action = ProjectAction | TenantAction | PlatformAction;

const projectRank = (r: ProjectRole) => PROJECT_ROLES.indexOf(r);
const tenantRank = (r: TenantRole) => TENANT_ROLES.indexOf(r);

/** A suspended or pending tenant allows only a look at its notice, and its billing. */
const WHEN_NOT_ACTIVE: readonly Action[] = ['tenant.view', 'tenant.billing'];
/** What a support session allows: looking, never changing. */
const SUPPORT_ALLOWED: readonly Action[] = ['tenant.view', 'view'];

/** The user's role on a project: a tenant admin is a maintainer on every project in the tenant. */
export function roleOn(user: User, ctx: Ctx): ProjectRole | null {
	const { tenant, project } = ctx;
	if (!tenant || !project || project.tenantId !== tenant.id) return null;
	if (user.byEmail) {
		if (!tenant.emailMembers || !tenant.role) return null;
		// Only a role set for them on this project: never the tenant's default, which would open
		// projects nobody chose to show them, and those added later.
		const set = ctx.memberships.find((m) => m.userId === user.id && m.projectId === project.id);
		if (!set || set.role === 'none') return null;
		return projectRank(set.role) > projectRank(BY_EMAIL_MOST) ? BY_EMAIL_MOST : set.role;
	}
	if (tenant.role === 'admin') return 'maintainer';
	if (tenant.role !== 'member') return null;
	// A role set for them on the project, derived from GitHub or by an admin, decides.
	const set = ctx.memberships.find((m) => m.userId === user.id && m.projectId === project.id);
	if (set) return set.role === 'none' ? null : set.role;
	// With managed access, a project nobody set a role on falls back to the tenant's default.
	if (
		tenant.access === 'managed' &&
		tenant.defaultProjectRole &&
		tenant.defaultProjectRole !== 'none'
	)
		return tenant.defaultProjectRole;
	return null;
}

export function can(user: User | null, action: Action, ctx: Ctx): boolean {
	// 1. no user, or a disabled one: no.
	if (!user || user.disabledAt) return false;
	// 2. a platform action: only a platform admin.
	if ((PLATFORM_ACTIONS as readonly string[]).includes(action))
		return user.platformRole === 'admin';

	// 3. a tenant or project action: the tenant must be active, and the user its member, or a
	//    platform admin in a support session for the read-only actions.
	const tenant = ctx.tenant;
	if (!tenant || tenant.status === 'deleted') return false;
	if (tenant.status !== 'active' && !WHEN_NOT_ACTIVE.includes(action)) return false;
	if (tenant.support) {
		if (user.platformRole !== 'admin' || !SUPPORT_ALLOWED.includes(action)) return false;
	} else if (!tenant.role) return false;
	// Nothing at all once the team stops taking people with no GitHub account (PM70).
	if (user.byEmail && !tenant.emailMembers) return false;

	if (action in TENANT_ACTIONS) {
		if (tenant.support) return true;
		return (
			tenantRank(user.byEmail ? 'member' : tenant.role!) >=
			tenantRank(TENANT_ACTIONS[action as TenantAction])
		);
	}

	// 4. a project action: the project must be in that tenant; then the project role decides.
	const project = ctx.project;
	if (!project || project.tenantId !== tenant.id) return false;
	const role = tenant.support ? 'viewer' : roleOn(user, ctx);
	if (!role) return false;
	// Someone with no GitHub account edits the backlog and bugs only, and accepts only if an admin said so.
	if (user.byEmail && action === 'edit-files') return false;
	if (
		user.byEmail &&
		action === 'accept' &&
		!ctx.memberships.some((m) => m.userId === user.id && m.projectId === project.id && m.mayAccept)
	)
		return false;
	// A hidden project is out of everyone's way except a maintainer's, who can unhide it.
	if (project.hidden && projectRank(role) < projectRank('maintainer')) return false;
	return projectRank(role) >= projectRank(PROJECT_ACTIONS[action as ProjectAction]);
}

/** The projects on the overview and in search: those the user can view. Others are a 404. */
export function visibleProjects<P extends Project>(
	user: User | null,
	projects: P[],
	ctx: Ctx
): P[] {
	return projects.filter((p) => can(user, 'view', { ...ctx, project: p }));
}

/** Two repositories with the same name in one tenant (a `web` in each of two GitHub
 * organisations) are addressed `/p/{owner}--{repo}`. GitHub forbids `--` in account names, so
 * the split is unambiguous (§5). */
export function parseRepoParam(param: string): { owner: string | null; repo: string } {
	const i = param.indexOf('--');
	return i > 0
		? { owner: param.slice(0, i), repo: param.slice(i + 2) }
		: { owner: null, repo: param };
}

/** The form of a repository's URL segment that resolves: the bare name, unless another project
 * in the tenant shares it. */
export function repoParam(
	p: { owner: string; repo: string },
	all: { owner: string; repo: string }[]
): string {
	const clash = all.some(
		(o) =>
			o.repo.toLowerCase() === p.repo.toLowerCase() &&
			o.owner.toLowerCase() !== p.owner.toLowerCase()
	);
	return clash ? `${p.owner}--${p.repo}` : p.repo;
}
