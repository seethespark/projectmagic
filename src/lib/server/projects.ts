// Projects as the database holds them: one per repository the App is installed on (spec §4).
import { parseRepoParam, repoParam, type Project } from '#lib/core/access.ts';
import { db } from './db.ts';

export interface ProjectRow extends Project {
	owner: string;
	repo: string;
	/** `name` from .projectmagic.yml, else the repository's. */
	name: string;
	/** GitHub's number for the installation, for its API and links. */
	installationId: number;
	/** Beyond the tenant's plan: listed on its Installations page, not shown or synced. */
	overLimit: boolean;
	/** How the project is addressed in `/p/{param}`: the repository name, or `owner--repo` where
	 * its tenant has two of that name (specs/tenants.md §5). */
	param: string;
	lastSyncAt: string | null;
	lastError: string | null;
	/** What the last edit left behind (§10.2): null when edits flow straight to main. */
	edits: { state: string; detail: string | null; pr: number | null } | null;
}

interface Row {
	id: string;
	tenant_id: string;
	owner: string;
	repo: string;
	installation_id: string;
	hidden: boolean;
	last_sync_at: Date | null;
	last_error: string | null;
	name: string | null;
	edit_state: string | null;
	edit_detail: string | null;
	edit_pr: number | null;
	over_limit: boolean;
}

const toProject = (r: Row): ProjectRow => ({
	id: String(r.id),
	overLimit: r.over_limit,
	tenantId: String(r.tenant_id),
	param: r.repo,
	owner: r.owner,
	repo: r.repo,
	name: r.name ?? r.repo,
	installationId: Number(r.installation_id),
	hidden: r.hidden,
	lastSyncAt: r.last_sync_at?.toISOString() ?? null,
	lastError: r.last_error,
	edits: r.edit_state ? { state: r.edit_state, detail: r.edit_detail, pr: r.edit_pr } : null
});

const COLUMNS = `p.project_id as id, p.tenant_id, p.owner, p.repo, i.github_installation_id as installation_id, p.hidden, p.last_sync_at, p.last_error, p.config_json->>'name' as name, p.edit_state, p.edit_detail, p.edit_pr, p.over_limit`;

/** The project joined to its installation, as `COLUMNS` reads it. */
const FROM = `project p join installation i on i.installation_id = p.installation_id and i.deleted_at is null`;

// `p.uninstalled_at is null`: still in the GitHub App.
/** A tenant's projects. Every lookup takes the tenant: nothing here reads across tenants. */
export async function allProjects(tenantId: string): Promise<ProjectRow[]> {
	const rows = await db()<Row[]>`
		select ${db().unsafe(COLUMNS)}
		from ${db().unsafe(FROM)}
		where p.tenant_id = ${tenantId} and p.deleted_at is null and p.uninstalled_at is null
		and not p.over_limit
		order by lower(p.repo), lower(p.owner)`;
	const projects = rows.map(toProject);
	for (const p of projects) p.param = repoParam(p, projects);
	return projects;
}

/** A project for work no request started, such as automatic acceptance (PM68). Its `param` may be
 * ambiguous, so it isn't for links. */
export async function projectById(id: string): Promise<ProjectRow | null> {
	const [r] = await db()<Row[]>`
		select ${db().unsafe(COLUMNS)} from ${db().unsafe(FROM)}
		where p.project_id = ${id} and p.deleted_at is null and p.uninstalled_at is null
		and not p.over_limit`;
	return r ? toProject(r) : null;
}

/** A project of this tenant by its address, `/p/{repo}` or `/p/{owner}--{repo}` (§5). A bare name
 * two projects share finds neither, rather than the wrong one. */
export async function projectByRepo(tenantId: string, param: string): Promise<ProjectRow | null> {
	const projects = await allProjects(tenantId);
	const bare = projects.filter((p) => p.repo.toLowerCase() === param.toLowerCase());
	if (bare.length === 1) return bare[0];
	if (bare.length > 1) return null;
	const { owner, repo } = parseRepoParam(param);
	if (!owner) return null;
	return (
		projects.find(
			(p) =>
				p.owner.toLowerCase() === owner.toLowerCase() && p.repo.toLowerCase() === repo.toLowerCase()
		) ?? null
	);
}

/** Which of these tenants have a project at this address: for a link from another of your tenants. */
export async function tenantsWithRepo(tenantIds: string[], param: string): Promise<string[]> {
	const found: string[] = [];
	for (const id of tenantIds) if (await projectByRepo(id, param)) found.push(id);
	return found;
}

/** For the webhook, which knows only GitHub's repository id: not scoped to a tenant. */
export async function projectByGitHubId(githubRepoId: number): Promise<ProjectRow | null> {
	const [r] = await db()<Row[]>`
		select ${db().unsafe(COLUMNS)} from ${db().unsafe(FROM)}
		where p.github_repo_id = ${githubRepoId} and p.deleted_at is null`;
	return r ? toProject(r) : null;
}

/** The current tenant's projects, or none if the user has no tenant. */
export const projectsFor = (locals: { tenant: { id: string } | null }): Promise<ProjectRow[]> =>
	locals.tenant ? allProjects(locals.tenant.id) : Promise.resolve([]);

/** For the cron: every live project of every active tenant. The one lookup not scoped to a
 * tenant, because the cron serves them all. */
export async function activeProjects(): Promise<ProjectRow[]> {
	const rows = await db()<Row[]>`
		select ${db().unsafe(COLUMNS)} from ${db().unsafe(FROM)}
		where p.deleted_at is null and p.uninstalled_at is null and not p.over_limit
			and p.tenant_id in (select tenant_id from tenant where status = 'active' and deleted_at is null)
		order by p.last_sync_at asc nulls first`;
	return rows.map(toProject);
}
