// Which projects a page load syncs again (§7.4), against a real Postgres. Skipped unless
// TEST_DATABASE_URL names a database this test may wipe, as in ops.db.test.ts.
import { readdirSync, readFileSync } from 'node:fs';
import postgres from 'postgres';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const url = process.env.TEST_DATABASE_URL;
const sql = url
	? postgres(url, {
			prepare: false,
			max: 2,
			onnotice: () => {},
			connection: { search_path: 'revalidate_test' }
		})
	: null;
const work: Promise<unknown>[] = [];
const syncProject = vi.fn();
vi.mock('./db.ts', () => ({ db: () => sql }));
vi.mock('./sync.ts', () => ({
	syncProject: () => syncProject(),
	syncInstallations: vi.fn()
}));
vi.mock('./github-app.ts', () => ({ asApp: () => ({}), installationClient: () => ({}) }));
vi.mock('./inference.ts', () => ({ inferProject: async () => 0 }));
vi.mock('./init-repo.ts', () => ({ initialiseRepo: vi.fn() }));
vi.mock('./project-state.ts', () => ({ forgetState: vi.fn() }));
vi.mock('./approve-edits.ts', () => ({ settleEdits: async () => {} }));
vi.mock('@vercel/functions', () => ({
	waitUntil: (p: Promise<unknown>) => void work.push(p.catch(() => {}))
}));
vi.mock('$app/env/private', () => ({ VERCEL_ENV: undefined }));

describe.skipIf(!sql)('revalidate', () => {
	let id: string;
	let load: () => Promise<void>;

	beforeAll(async () => {
		await sql!.unsafe(
			'drop schema if exists revalidate_test cascade; create schema revalidate_test'
		);
		for (const f of readdirSync('migrations').sort())
			await sql!.unsafe(readFileSync(`migrations/${f}`, 'utf8'));
		const [t] = await sql!`insert into tenant (slug, name, status)
			values ('acme', 'Acme', 'active') returning id`;
		await sql!`insert into installation (id, tenant_id, account_login) values (99, ${t.id}, 'acme')`;
		const [p] =
			await sql!`insert into project (github_repo_id, owner, repo, installation_id, tenant_id)
			values (10, 'acme', 'web', 99, ${t.id}) returning id`;
		id = String(p.id);
		const { revalidate } = await import('./sync-runner.ts');
		load = async () => {
			await revalidate([id]);
			await Promise.all(work.splice(0));
		};
	});
	beforeEach(async () => {
		syncProject.mockReset().mockRejectedValue(new Error('GitHub 500'));
		await sql!`delete from job_run`;
		await sql!`update project set last_sync_at = null, last_error = null, sync_started_at = null`;
	});
	afterAll(() => sql?.end());

	it('tries a project whose first read failed once, however often pages load', async () => {
		await load();
		const [p] = await sql!`select last_error, last_sync_at from project`;
		expect(p).toMatchObject({ last_error: 'GitHub 500', last_sync_at: null });
		await load();
		await load();
		expect(syncProject).toHaveBeenCalledTimes(1);
	});

	it('tries it again ten minutes later', async () => {
		await load();
		await sql!`update job_run set started_at = now() - interval '11 minutes'`;
		await load();
		expect(syncProject).toHaveBeenCalledTimes(2);
	});

	it('does the same for one that used to sync', async () => {
		await sql!`update project set last_sync_at = now() - interval '1 hour', last_error = 'x'`;
		await load();
		await load();
		expect(syncProject).toHaveBeenCalledTimes(1);
	});
});
