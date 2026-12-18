// Demo data for a local database (`make seed`, PM86): a team, four people and two projects whose
// files are the parser's own test fixtures, stored as the sync stores them, so the project pages
// show real backlogs without GitHub. For development and Playwright only: it refuses any database
// that isn't on this machine, and does nothing if the team is there already.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Sql } from 'postgres';
import { parseBlob } from '#lib/core/blob.ts';
import { PARSER_VERSION } from './sync.ts';

export const SEED_TEAM = 'acme-demo';

/** The repositories, with each branch's files, from `test/fixtures/<repo>/<branch>/`. */
const REPOS: { repo: string; branches: Record<string, string[]> }[] = [
	{ repo: 'orchard', branches: { main: ['backlog.md', 'PROGRESS.md'] } },
	{
		repo: 'lantern',
		branches: { main: ['backlog.md', 'PROGRESS.md'], 'feat/sketch-editor': ['PROGRESS.md'] }
	}
];

/** A file's git blob id, as GitHub would give it. */
export const blobOid = (text: string) =>
	createHash('sha1')
		.update(`blob ${Buffer.byteLength(text)}\0${text}`)
		.digest('hex');

export function isLocal(url: string): boolean {
	const host = new URL(url).hostname;
	return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
}

export async function seed(
	sql: Sql,
	read = (path: string) => readFileSync(path, 'utf8')
): Promise<'seeded' | 'already'> {
	return sql.begin(async (tx) => {
		const [has] = await tx`select 1 from tenant where slug = ${SEED_TEAM} and deleted_at is null`;
		if (has) return 'already';
		const person = async (who: {
			login?: string;
			github?: number;
			name: string;
			email?: string;
			admin?: boolean;
		}) =>
			String(
				(
					await tx`insert into account (github_id, github_login, name, login_email, platform_role)
						values (${who.github ?? null}, ${who.login ?? null}, ${who.name}, ${who.email ?? null},
							${who.admin ? 'admin' : 'none'})
						returning account_id`
				)[0].account_id
			);
		const ada = await person({ login: 'ada-demo', github: 900001, name: 'Ada Admin', admin: true });
		const bo = await person({ login: 'bo-demo', github: 900002, name: 'Bo Editor' });
		const cy = await person({ login: 'cy-demo', github: 900003, name: 'Cy Viewer' });
		const dee = await person({ name: 'Dee Client', email: 'dee@example.com' });

		const [team] = await tx`insert into tenant (slug, name, status, created_by_account_id)
			values (${SEED_TEAM}, 'Acme (demo)', 'active', ${ada}) returning tenant_id`;
		await tx`insert into tenant_setting (tenant_id, access, email_members)
			values (${team.tenant_id}, 'managed', true)`;
		await tx`insert into tenant_membership (tenant_id, account_id, role) values
			(${team.tenant_id}, ${ada}, 'admin'), (${team.tenant_id}, ${bo}, 'member'),
			(${team.tenant_id}, ${cy}, 'member'), (${team.tenant_id}, ${dee}, 'member')`;
		const [install] = await tx`insert into installation (github_installation_id, tenant_id,
				github_account_login, github_account_type, repository_selection)
			values (900000, ${team.tenant_id}, ${SEED_TEAM}, 'Organization', 'selected')
			returning installation_id`;

		for (const [n, { repo, branches }] of REPOS.entries()) {
			const [p] =
				await tx`insert into project (github_repo_id, owner, repo, installation_id, tenant_id,
					initialised_at, last_sync_at)
				values (${900100 + n}, ${SEED_TEAM}, ${repo}, ${install.installation_id}, ${team.tenant_id}, now(), now())
				returning project_id`;
			await tx`insert into project_membership (account_id, project_id, role, source) values
				(${ada}, ${p.project_id}, 'maintainer', 'manual'), (${bo}, ${p.project_id}, 'editor', 'manual'),
				(${cy}, ${p.project_id}, 'viewer', 'manual'), (${dee}, ${p.project_id}, 'editor', 'manual')`;
			for (const [branch, files] of Object.entries(branches)) {
				const texts = files.map((f) =>
					read(`test/fixtures/${repo}/${branch.replace('/', '-')}/${f}`)
				);
				await tx`insert into cache.branch (project_id, name, head_oid, committed_at, active)
					values (${p.project_id}, ${branch}, ${blobOid(branch + texts.join(''))}, now(), true)`;
				for (const [i, path] of files.entries()) {
					const text = texts[i];
					const oid = blobOid(text);
					const kind = path === 'backlog.md' ? 'backlog' : 'progress';
					await tx`insert into cache.branch_file (project_id, branch_name, path, oid)
						values (${p.project_id}, ${branch}, ${path}, ${oid})`;
					await tx`insert into cache.blob_text (oid, text) values (${oid}, ${text}) on conflict do nothing`;
					const json = JSON.parse(JSON.stringify(parseBlob(kind, text, repo, 'main')));
					await tx`insert into cache.blob_parse (oid, kind, parsed_json, parser_version)
						values (${oid}, ${kind}, ${tx.json(json)}, ${PARSER_VERSION}) on conflict do nothing`;
				}
			}
		}
		return 'seeded';
	}) as Promise<'seeded' | 'already'>;
}
