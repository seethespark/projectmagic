// `make seed` (PM86) against a real Postgres: the projects it makes load through the same code as a
// synced project's. Skipped unless TEST_DATABASE_URL names a database this test may wipe.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { freshSchema, testSql } from './test-database.ts';

const sql = testSql('seed');
vi.mock('./db.ts', () => ({ db: () => sql }));
vi.mock('$app/env/private', () => ({
	TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
	INFERENCE_DAILY_TOKEN_LIMIT: 50000,
	BILLING_PROVIDER: undefined
}));

describe.skipIf(!sql)('make seed', () => {
	beforeAll(async () => {
		await freshSchema('seed', sql!);
	});
	afterAll(async () => {
		await sql!.end();
	});

	it('makes a team whose projects load like synced ones, once', async () => {
		const { seed } = await import('./seed.ts');
		expect(await seed(sql!)).toBe('seeded');
		expect(await seed(sql!)).toBe('already');
		const { loadProjectState } = await import('./project-state.ts');
		const projects = await sql!<
			{ id: string; repo: string }[]
		>`select project_id as id, repo from project order by repo`;
		expect(projects.map((p) => p.repo)).toEqual(['lantern', 'orchard']);
		for (const p of projects) {
			const s = await loadProjectState(String(p.id));
			expect(s.hasBacklog).toBe(true);
			expect(s.items.length).toBeGreaterThan(5);
		}
		const people =
			await sql!`select github_login, login_email, platform_role from account order by account_id`;
		expect(people.map((u) => u.github_login ?? u.login_email)).toEqual([
			'ada-demo',
			'bo-demo',
			'cy-demo',
			'dee@example.com'
		]);
	});

	it('refuses a database that isn’t on this machine', async () => {
		const { isLocal } = await import('./seed.ts');
		expect(isLocal('postgresql://u:p@localhost:5432/x')).toBe(true);
		expect(isLocal('postgresql://u:p@127.0.0.1/x')).toBe(true);
		expect(isLocal('postgresql://u:p@ep-cool-1.eu-west-2.aws.neon.tech/x')).toBe(false);
	});
});
