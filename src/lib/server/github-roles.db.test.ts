// Writing a person's roles from GitHub, against a real Postgres. Skipped unless TEST_DATABASE_URL
// names a database this test may wipe.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { freshSchema, testSql } from './test-database.ts';
import type { GitHubClient } from './github-client.ts';

const sql = testSql('github_roles');
vi.mock('./db.ts', () => ({ db: () => sql }));

const gh = {
	rest: async () => ({
		body: { repositories: [{ id: 1, permissions: { push: true } }] },
		next: null
	})
} as unknown as GitHubClient;

describe.skipIf(!sql)('roles from GitHub', () => {
	let R: typeof import('./github-roles.ts');
	let person: string;
	let team: string;

	beforeAll(async () => {
		await freshSchema('github_roles', sql!);
		R = await import('./github-roles.ts');
		[{ id: person }] = await sql!`insert into account (github_id, github_login, name)
			values (1, 'bo', 'bo') returning account_id as id`;
		[{ id: team }] = await sql!`insert into tenant (slug, name) values ('acme', 'Acme')
			returning tenant_id as id`;
		await sql!`insert into tenant_membership (tenant_id, account_id, role)
			values (${team}, ${person}, 'admin')`;
		const [i] = await sql!`insert into installation
			(github_installation_id, tenant_id, github_account_login)
			values (99, ${team}, 'acme') returning installation_id as id`;
		await sql!`insert into project (github_repo_id, owner, repo, installation_id, tenant_id)
			values (1, 'acme', 'web', ${i.id}, ${team})`;
	});
	afterAll(() => sql?.end());

	const roles = () =>
		sql!`select role from project_membership where account_id = ${person} and deleted_at is null`;

	it('keeps when they were last read', async () => {
		await R.refreshGithubRoles(gh, person, team);
		expect(await roles()).toEqual([{ role: 'editor' }]);
		const [m] = await sql!`select github_roles_read_at from tenant_membership
			where account_id = ${person}`;
		expect(m.github_roles_read_at).toBeInstanceOf(Date);
	});

	it('still writes the roles before the migration has added that column', async () => {
		await sql!`alter table tenant_membership drop column github_roles_read_at`;
		await sql!`delete from project_membership`;
		await R.refreshGithubRoles(gh, person, team);
		expect(await roles()).toEqual([{ role: 'editor' }]);
	});
});
