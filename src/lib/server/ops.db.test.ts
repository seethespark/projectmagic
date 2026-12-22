// Observability against a real Postgres (EP2): what is recorded, what the Operations tab reads, the
// alerts opening and clearing.
// Skipped unless TEST_DATABASE_URL names a database this test may wipe, for example:
//   docker run -d -e POSTGRES_PASSWORD=pm -p 54329:5432 postgres:18
//   TEST_DATABASE_URL=postgresql://postgres:pm@localhost:54329/postgres npx vitest --run ops.db
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { formatId } from '#lib/core/ids.ts';
import { attention } from '#lib/core/ops.ts';
import { freshSchema, testSql } from './test-database.ts';

const sql = testSql('ops');
vi.mock('./db.ts', () => ({ db: () => sql }));
vi.mock('@vercel/functions', () => ({
	waitUntil: (p: Promise<unknown>) => void p.catch(() => {})
}));
vi.mock('$app/env/private', () => ({
	BOOTSTRAP_ADMIN_GITHUB_LOGIN: 'Boss',
	INFERENCE_DAILY_TOKEN_LIMIT: 50000,
	BILLING_PROVIDER: 'stub',
	BILLING_STUB: '1',
	VERCEL_ENV: undefined,
	CRON_SECRET: 'x',
	GITHUB_APP_ID: '1',
	GITHUB_APP_PRIVATE_KEY: 'k',
	GITHUB_WEBHOOK_SECRET: 's',
	TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64')
}));

/** A tenant with one project in an installation, and a member. */
async function seed() {
	const [u] =
		await sql!`insert into account (github_id, github_login, platform_role, refresh_token_enc)
		values (1, 'sam', 'admin', 'x') returning account_id as id`;
	const [t] =
		await sql!`insert into tenant (slug, name, status) values ('acme', 'Acme', 'active') returning tenant_id as id`;
	const [i] =
		await sql!`insert into installation (github_installation_id, tenant_id, github_account_login)
		values (99, ${t.id}, 'acme') returning installation_id as id`;
	const [p] =
		await sql!`insert into project (github_repo_id, owner, repo, installation_id, tenant_id)
		values (10, 'acme', 'web', ${i.id}, ${t.id}) returning project_id as id`;
	return { user: String(u.id), tenant: String(t.id), project: String(p.id) };
}

describe.skipIf(!sql)('observability on a database', () => {
	afterAll(() => sql?.end());

	describe('on the baseline schema', () => {
		let ids: Awaited<ReturnType<typeof seed>>;
		let ops: typeof import('./ops.ts');
		let view: typeof import('./ops-view.ts');

		beforeAll(async () => {
			await freshSchema('ops', sql!);
			ids = await seed();
			ops = await import('./ops.ts');
			view = await import('./ops-view.ts');
		});

		it('groups errors by fingerprint, and reopens a resolved one that recurs', async () => {
			const a = await ops.recordError({
				source: 'server',
				route: '/p/[repo]',
				message: 'GitHub 502 on PR 12',
				userId: ids.user
			});
			await ops.recordError({
				source: 'server',
				route: '/p/[repo]',
				message: 'GitHub 503 on PR 97'
			});
			const [g] = await view.errorGroups();
			expect(g).toMatchObject({ occurrences: 2, day: 2, resolvedAt: null });
			expect(await view.errorByRef(a)).toBe(g.fingerprint);
			await sql!`update error_group set resolved_at = now()`;
			expect(await view.errorGroups()).toEqual([]);
			await ops.recordError({
				source: 'server',
				route: '/p/[repo]',
				message: 'GitHub 500 on PR 3'
			});
			expect((await view.errorGroups())[0]).toMatchObject({ occurrences: 3, resolvedAt: null });
			const d = await view.errorDetail(g.fingerprint);
			expect(d!.occurrences.map((o) => o.user)).toContain('sam');
		});

		it('keeps values out of what it records (BUG20)', async () => {
			await ops.recordError({
				source: 'server',
				route: '/invite/[token]',
				message: 'Key (lower(login_email))=(pat@x.test) already exists.',
				stack: 'Error: for pat@x.test\n    at accept'
			});
			const rows =
				await sql!`select message, stack from error_occurrence where route = '/invite/[token]'`;
			expect(rows).toEqual([
				{
					message: 'Key (lower(login_email))=(…) already exists.',
					stack: 'Error: for …@…\n    at accept'
				}
			]);
			await ops.failed('email', {}, new Error('Postmark refused pat@x.test'));
			const [job] = await sql!`select error from job_run where kind = 'email'`;
			expect(job.error).toBe('Postmark refused …@…');
		});

		it('records a refusal anyone can cause at most once an hour (BUG16)', async () => {
			for (let i = 0; i < 5; i++)
				await ops.failedAtMost('webhook signature', {}, 'The signature doesn’t match');
			const [r] =
				await sql!`select count(*)::int as n from job_run where kind = 'webhook signature'`;
			expect(r.n).toBe(1);
		});

		it('stops keeping browser reports when the hour’s are used up (BUG17)', async () => {
			expect(await ops.clientErrorsFull()).toBe(false);
			await sql!`insert into error_group (fingerprint, source, message) values ('flood', 'client', 'm')`;
			await sql!`insert into error_occurrence (ref, fingerprint, source, message)
				select 'r' || g, 'flood', 'client', 'm' from generate_series(1, ${ops.CLIENT_ERRORS_AN_HOUR}) g`;
			expect(await ops.clientErrorsFull()).toBe(true);
			await sql!`delete from error_occurrence where fingerprint = 'flood'`;
			await sql!`delete from error_group where fingerprint = 'flood'`;
		});

		it('records background work, and rethrows from track', async () => {
			await expect(
				ops.track('digest', { tenantId: ids.tenant }, async () => {
					throw new Error('Slack said 404');
				})
			).rejects.toThrow('Slack said 404');
			const [j] = await view.jobs({ kind: 'digest' });
			expect(j).toMatchObject({ outcome: 'failed', error: 'Slack said 404', tenant: 'acme' });
			// Skips are recorded once a day, not every time.
			await ops.skipped('delivery', { projectId: ids.project }, 'no table');
			await ops.skipped('delivery', { projectId: ids.project }, 'no table');
			expect(await view.jobs({ kind: 'delivery' })).toHaveLength(1);
		});

		it('turns what is wrong into attention, for every tenant and for one', async () => {
			await sql!`update project set last_error = 'GitHub 401: Bad credentials', fail_count = 4,
				failing_since = now() - interval '3 hours', sync_started_at = now() - interval '20 minutes'
				where project_id = ${ids.project}`;
			await sql!`update installation set token_error = 'GitHub 401: A JSON web token could not be decoded'
				where github_installation_id = 99`;
			await sql!`insert into pending_edit (project_id, account_id, item_id, op, claimed_at)
				values (${ids.project}, ${ids.user}, 'PM1', '{}', now() - interval '40 minutes')`;
			await sql!`insert into cron_run (started_at, ended_at, ok, steps_json)
				values (now() - interval '2 hours', now() - interval '2 hours', true, '[]')`;
			const keys = attention(await view.snapshot()).map((a) => a.key);
			expect(keys).toEqual(
				expect.arrayContaining([
					`token:99`,
					`stuck:${formatId('project', ids.project)}`,
					`claimed:${formatId('project', ids.project)}`,
					'job:digest'
				])
			);
			// Its sync fails because the installation's token is refused: listed once, there.
			expect(keys).not.toContain(`sync:${formatId('project', ids.project)}`);
			expect(keys).not.toContain('migrations');
			const other =
				await sql!`insert into tenant (slug, name, status) values ('other', 'Other', 'active') returning tenant_id as id`;
			expect(attention(await view.snapshot(String(other[0].id)))).toEqual([]);
		});

		it('opens alerts once, and closes them when they clear', async () => {
			const alerts = await import('./alerts.ts');
			const first = await alerts.checkAlerts();
			expect(first.opened).toBeGreaterThan(0);
			expect((await alerts.checkAlerts()).opened).toBe(0);
			await sql!`update installation set token_error = null`;
			const after = await alerts.checkAlerts();
			expect(after.closed).toBe(1);
			expect((await alerts.openAlerts()).map((a) => a.key)).not.toContain('token:99');
		});

		it('fixes a stuck sync and releases claimed edits from the Operations tab', async () => {
			vi.doMock('./sync-runner.ts', () => ({
				syncNow: async () => 'ran',
				syncProjectList: async () => 0
			}));
			vi.resetModules();
			const actions = await import('./ops-actions.ts');
			expect(
				await actions.runAction('unstick', { project: formatId('project', ids.project) }, ids.user)
			).toEqual({
				ok: true,
				message: 'Cleared, and synced.'
			});
			const [p] = await sql!`select sync_started_at from project where project_id = ${ids.project}`;
			expect(p.sync_started_at).toBeNull();
			expect(
				await actions.runAction('release', { project: formatId('project', ids.project) }, ids.user)
			).toMatchObject({
				ok: true,
				message: 'Released. Edits: 1.'
			});
			expect(await actions.runAction('resolve', {}, ids.user)).toEqual({
				ok: false,
				message: 'Which error?'
			});
			// A failed job's run is kept under Background work, but leaves the attention list.
			expect(await actions.runAction('dismiss', { kind: 'digest' }, ids.user)).toEqual({
				ok: true,
				message: 'Dismissed. Failures: 1.'
			});
			expect(attention(await view.snapshot()).map((a) => a.key)).not.toContain('job:digest');
			expect(await view.jobs({ kind: 'digest' })).toHaveLength(1);
			const audit = await sql!`select action from audit_entry order by created_at`;
			expect(audit.map((a) => a.action)).toEqual(
				expect.arrayContaining(['platform.ops.unstick', 'platform.ops.release'])
			);
			vi.doUnmock('./sync-runner.ts');
		});

		it('lists a person’s failed edits until they edit the item again', async () => {
			await sql!`insert into edit_attempt (project_id, account_id, item_id, op, error, created_at)
				values (${ids.project}, ${ids.user}, 'PM2', 'edit', 'GitHub said 409', now() - interval '1 hour')`;
			expect(await view.failedEdits(ids.user, [ids.project])).toMatchObject([
				{ item: 'PM2', error: 'GitHub said 409' }
			]);
			await sql!`insert into edit_attempt (project_id, account_id, item_id, op) values (${ids.project}, ${ids.user}, 'PM2', 'edit')`;
			expect(await view.failedEdits(ids.user, [ids.project])).toEqual([]);
		});

		it('purges records past 90 days', async () => {
			await sql!`update job_run set started_at = now() - interval '100 days' where kind = 'digest'`;
			const r = await ops.purgeOpsRecords();
			expect(r.job_run).toBe(1);
		});
	});
});
