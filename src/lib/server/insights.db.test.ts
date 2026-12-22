// The Insights API and its agents (PM96, PM97), against a real Postgres. Skipped unless
// TEST_DATABASE_URL names a database this test may wipe, as in ops.db.test.ts.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { freshSchema, testSql } from './test-database.ts';

const sql = testSql('insights');
vi.mock('./db.ts', () => ({ db: () => sql }));
vi.mock('@vercel/functions', () => ({ waitUntil: () => {} }));

describe.skipIf(!sql)('the Insights API', () => {
	let I: typeof import('./insights.ts');
	let S: typeof import('./service-accounts.ts');
	let E: typeof import('./events.ts');
	let admin: string;
	let token: string;

	const ask = async (endpoint: string, query = '', t: string | null = `Bearer ${token}`) =>
		I.insights(endpoint, new URLSearchParams(query), t);
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	const body = async (endpoint: string, query = ''): Promise<any> => {
		const a = await ask(endpoint, query);
		expect(a.status).toBe(200);
		return 'body' in a ? a.body : null;
	};
	const made = async (name: string) => {
		const r = await S.createAgent(name, admin);
		if (!r.ok) throw new Error(r.problem.code);
		return r.token;
	};
	const agentId = async () => (await S.listAgents())![0].id;

	beforeAll(async () => {
		await freshSchema('insights', sql!);
		I = await import('./insights.ts');
		S = await import('./service-accounts.ts');
		E = await import('./events.ts');
	});
	afterAll(() => sql?.end());
	beforeEach(async () => {
		await sql!`truncate insights_request, service_account_token, service_account, feature_event_day,
			deploy, feedback, error_occurrence, error_group, job_run, cron_run, project, tenant cascade`;
		// The cascade takes accounts too.
		[{ account_id: admin }] = await sql!<{ account_id: string }[]>`
			insert into account (login_email, name, platform_role) values ('ada@example.com', 'Ada Lovelace', 'admin')
			returning account_id`;
		token = await made('triage');
	});

	it('answers only a current token, and keeps only its hash', async () => {
		expect((await ask('events')).status).toBe(200);
		for (const t of [null, 'Bearer pmi_wrong', token, `Basic ${token}`])
			expect((await ask('events', '', t)).status, String(t)).toBe(401);
		const kept = JSON.stringify(
			await sql!`select * from service_account_token, projectmagic_log.service_account_token_log`
		);
		expect(kept).not.toContain(token.slice(4));
		await sql!`update service_account_token set created_at = now() - interval '91 days',
			expires_at = now() - interval '1 day'`;
		expect((await ask('events')).status).toBe(401);
	});

	it('gives a token 90 days and no more', async () => {
		await expect(
			sql!`update service_account_token set expires_at = created_at + interval '91 days'`
		).rejects.toThrow('service_account_token_90_days');
	});

	it('lets the old token work one more day after a new one, and neither once removed', async () => {
		const id = await agentId();
		const next = await S.renewAgent(id, admin);
		const [old] = await sql!<{ soon: boolean }[]>`
			select expires_at <= now() + interval '1 day' as soon from service_account_token
			order by service_account_token_id limit 1`;
		expect(old.soon).toBe(true);
		expect(next.ok && (await S.agentFor(`Bearer ${next.token}`))).toBe(id);
		expect(await S.agentFor(`Bearer ${token}`)).toBe(id);
		await S.removeAgent(id, admin);
		expect(await S.agentFor(`Bearer ${token}`)).toBeNull();
		expect(next.ok && (await S.agentFor(`Bearer ${next.token}`))).toBeNull();
	});

	it('names each agent once', async () => {
		expect(await S.createAgent('triage', admin)).toMatchObject({
			problem: { code: 'agent.name_taken' }
		});
		expect(await S.createAgent('Not a name', admin)).toMatchObject({
			problem: { code: 'agent.name_form' }
		});
	});

	it('records every call, and stops an agent that asks too often', async () => {
		await ask('events', 'days=7');
		await ask('nothing');
		await ask('events', 'days=x');
		expect(
			await sql!`select endpoint, status, parameters_json from insights_request order by insights_request_id`
		).toMatchObject([
			{ endpoint: 'events', status: 200, parameters_json: { days: 7 } },
			{ endpoint: 'unknown', status: 404 },
			{ endpoint: 'events', status: 400 }
		]);
		for (let i = 3; i < I.CALLS_AN_HOUR; i++) await ask('deploys');
		expect((await ask('deploys')).status).toBe(429);
		expect(await sql!`select 1 from insights_request`).toHaveLength(I.CALLS_AN_HOUR);
	});

	it('gives no answer it cannot record', async () => {
		await sql!`alter table insights_request rename to insights_request_gone`;
		try {
			expect((await ask('deploys')).status).toBe(503);
		} finally {
			await sql!`alter table insights_request_gone rename to insights_request`;
		}
	});

	it('gives feedback with no name, address, repository or small group', async () => {
		const [t] = await sql!<{ tenant_id: string }[]>`
			insert into tenant (slug, name) values ('acme', 'Acme Pottery') returning tenant_id`;
		for (let i = 0; i < 5; i++) {
			const [u] = await sql!<{ account_id: string }[]>`
				insert into account (login_email, name) values (${`p${i}@example.com`}, ${`Person ${i}`})
				returning account_id`;
			await sql!`insert into feedback (account_id, tenant_id, score, page)
				values (${u.account_id}, ${t.tenant_id}, 4, '/p/kiln-secrets/i/W1')`;
		}
		await sql!`insert into feedback (account_id, score, comment, page)
			values (${admin}, 1, 'Ada at Acme Pottery, ada@example.com, 07700900123', '/activity')`;
		const b = await body('feedback');
		expect(b.scores).toMatchObject([{ page: '/p/[repo]/i/[id]', count: 5, average: 4 }]);
		expect(b.suppressedGroups).toBe(1);
		expect(b.comments).toHaveLength(1);
		const all = JSON.stringify(b);
		for (const s of ['Ada', 'Acme', 'Pottery', 'example.com', '900123', 'kiln', admin])
			expect(all, s).not.toContain(s);
		expect(b.comments[0]).not.toHaveProperty('page');
	});

	it('counts the people behind a score, not their scores', async () => {
		for (let i = 0; i < 6; i++)
			await sql!`insert into feedback (account_id, score, page) values (${admin}, 1, '/activity')`;
		expect(await body('feedback')).toMatchObject({ scores: [], suppressedGroups: 1 });
	});

	it('counts and notes nothing from a preview, which shares production’s database', async () => {
		vi.stubEnv('VERCEL_ENV', 'preview');
		try {
			vi.resetModules();
			await (await import('./insights.ts')).noteDeploy();
			await (await import('./events.ts')).countEvent('feedback.sent', 'sent');
		} finally {
			vi.unstubAllEnvs();
		}
		expect(await sql!`select 1 from deploy union all select 1 from feature_event_day`).toHaveLength(
			0
		);
	});

	it('notes a build again later when the first try failed', async () => {
		vi.resetModules();
		const fresh = await import('./insights.ts');
		await sql!`alter table deploy rename to deploy_gone`;
		try {
			await fresh.noteDeploy(0);
		} finally {
			await sql!`alter table deploy_gone rename to deploy`;
		}
		// Not on the very next request.
		await fresh.noteDeploy(1_000);
		expect(await sql!`select 1 from deploy`).toHaveLength(0);
		await fresh.noteDeploy(120_000);
		expect(await sql!`select 1 from deploy`).toHaveLength(1);
	});

	it('leaves one full token after two renewals at once, and none of either half alone', async () => {
		const id = await agentId();
		await Promise.all([S.renewAgent(id, admin), S.renewAgent(id, admin)]);
		const long = await sql!`select 1 from service_account_token
			where expires_at > now() + interval '2 days'`;
		expect(long).toHaveLength(1);
	});

	it('gives errors by fingerprint and route, never the message', async () => {
		await sql!`insert into error_group (fingerprint, source, route, message)
			values ('server:abc', 'server', '/p/[repo]', 'no repo kiln-secrets for pat')`;
		await sql!`insert into error_occurrence (ref, fingerprint, source, route, message, version)
			values ('R1', 'server:abc', 'server', '/p/[repo]', 'kiln-secrets', 'abc1234')`;
		const b = await body('errors');
		expect(b.errors).toMatchObject([
			{ fingerprint: 'server:abc', route: '/p/[repo]', count: 1, build: 'abc1234' }
		]);
		expect(JSON.stringify(b)).not.toContain('kiln');
	});

	it('gives counts of features, hiding the small ones', async () => {
		await E.countEvent('item.accepted', 'person');
		for (let i = 0; i < 6; i++) await E.countEvent('item.changed', 'add');
		const b = await body('events');
		expect(b.events).toMatchObject([
			{ event: 'item.accepted', outcome: 'person', count: '<5' },
			{ event: 'item.changed', outcome: 'add', count: 6 }
		]);
		expect(b.declared['item.accepted']).toContain('person');
	});

	it('gives job and cron outcomes, and each build once', async () => {
		await sql!`insert into job_run (kind, outcome, error) values ('sync', 'failed', 'kiln-secrets broke')`;
		await sql!`insert into cron_run (ok) values (true)`;
		const b = await body('jobs');
		expect(b.jobs).toMatchObject([
			{ kind: 'sync', outcome: 'failed', count: 1 },
			{ kind: 'cron', outcome: 'ok', count: 1 }
		]);
		expect(JSON.stringify(b)).not.toContain('kiln');
		await I.noteDeploy();
		await I.noteDeploy();
		expect((await body('deploys')).deploys).toHaveLength(1);
	});

	it('removes what is past 400 days', async () => {
		await sql!`insert into feature_event_day (event, outcome, day) values
			('a', 'b', current_date - 401), ('a', 'b', current_date - 399)`;
		expect(await I.purgeInsights()).toBe(1);
	});
});
