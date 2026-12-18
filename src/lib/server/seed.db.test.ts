// `make seed` (PM86) against a real Postgres: the projects it makes load through the same code as a
// synced project's. Skipped unless TEST_DATABASE_URL names a database this test may wipe.
import { readdirSync, readFileSync } from 'node:fs';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const url = process.env.TEST_DATABASE_URL;
const sql = url
	? postgres(url, {
			prepare: false,
			max: 4,
			onnotice: () => {},
			connection: { search_path: 'seed_test' }
		})
	: null;
vi.mock('./db.ts', () => ({ db: () => sql }));
vi.mock('$app/env/private', () => ({
	TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
	INFERENCE_DAILY_TOKEN_LIMIT: 50000,
	BILLING_PROVIDER: undefined
}));

describe.skipIf(!sql)('make seed', () => {
	beforeAll(async () => {
		await sql!.unsafe('drop schema if exists seed_test cascade; create schema seed_test');
		for (const f of readdirSync('migrations').sort())
			await sql!.unsafe(readFileSync(`migrations/${f}`, 'utf8'));
	});
	afterAll(async () => {
		await sql!.unsafe('drop schema if exists seed_test cascade');
		await sql!.end();
	});

	it('makes a team whose projects load like synced ones, once', async () => {
		const { seed } = await import('./seed.ts');
		expect(await seed(sql!)).toBe('seeded');
		expect(await seed(sql!)).toBe('already');
		const { loadProjectState } = await import('./project-state.ts');
		const projects = await sql!<
			{ id: string; repo: string }[]
		>`select id, repo from project order by repo`;
		expect(projects.map((p) => p.repo)).toEqual(['lantern', 'orchard']);
		for (const p of projects) {
			const s = await loadProjectState(String(p.id));
			expect(s.hasBacklog).toBe(true);
			expect(s.items.length).toBeGreaterThan(5);
		}
		const people =
			await sql!`select github_login, login_email, platform_role from app_user order by id`;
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
