// The Slack app (PM43) against a real Postgres, with Slack answered here: adding it to a workspace,
// a person linking their account, and the daily message. Skipped unless TEST_DATABASE_URL names a
// database this test may wipe, as in ops.db.test.ts.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { freshSchema, testSql } from './test-database.ts';

const sql = testSql('slack');
vi.mock('./db.ts', () => ({ db: () => sql }));
vi.mock('@vercel/functions', () => ({ waitUntil: () => {} }));
vi.mock('$app/env/private', () => ({
	SESSION_SECRET: 's',
	SLACK_CLIENT_ID: 'cid',
	SLACK_CLIENT_SECRET: 'csecret',
	SLACK_SIGNING_SECRET: 'sig',
	GITHUB_APP_ID: '1',
	GITHUB_APP_PRIVATE_KEY: 'k',
	GITHUB_WEBHOOK_SECRET: 's',
	CRON_SECRET: 'x',
	TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64')
}));
vi.mock('./project-state.ts', () => ({
	loadProjectState: async (id: string) => ({
		name: `project ${id}`,
		hasBacklog: true,
		items: [{ id: `W${id}`, titleText: 'T', status: 'built', waiting: 'the check' }]
	})
}));
vi.mock('./delivery.ts', () => ({ loadEvents: async () => ({ changes: [] }) }));

interface Call {
	method: string;
	token: string | null;
	params: Record<string, unknown>;
}
let calls: Call[] = [];
/** Slack's answers, by method; a function may refuse. */
let slack: Record<string, (c: Call) => Record<string, unknown>> = {};
const O = 'https://pm.test';

describe.skipIf(!sql)('the Slack app', () => {
	let S: typeof import('./slack.ts');
	const ids: Record<string, string> = {};
	const back = (u: string, extra: Record<string, string> = {}) =>
		new URLSearchParams({ code: 'c', state: new URL(u).searchParams.get('state')!, ...extra });
	const install = async (who: string, tenant = ids.acme) =>
		S.finishInstall(ids[who], back(S.installUrl(tenant, ids[who], O)), O);
	const link = async (who: string, slackUser: string, team = 'T1') => {
		slack['openid.connect.userInfo'] = () => ({
			'https://slack.com/user_id': slackUser,
			'https://slack.com/team_id': team,
			'https://slack.com/team_name': 'Acme Slack'
		});
		return S.finishLink(ids[who], back(S.linkUrl(ids[who], O)), O);
	};
	const posted = () => calls.filter((c) => c.method === 'chat.postMessage');

	beforeAll(async () => {
		await freshSchema('slack', sql!);
		for (const [n, login] of ['ana', 'bo', 'cy', 'di'].entries()) {
			const [u] = await sql!`insert into account (github_id, github_login)
				values (${n + 1}, ${login}) returning account_id as id`;
			ids[login] = String(u.id);
		}
		for (const [n, slug] of ['acme', 'beta'].entries()) {
			const [t] = await sql!`insert into tenant (slug, name, status)
				values (${slug}, ${slug}, 'active') returning tenant_id as id`;
			ids[slug] = String(t.id);
			const [inst] =
				await sql!`insert into installation (github_installation_id, tenant_id, github_account_login)
				values (${90 + n}, ${t.id}, ${slug}) returning installation_id as id`;
			const [p] =
				await sql!`insert into project (github_repo_id, owner, repo, installation_id, tenant_id)
				values (${n + 10}, ${slug}, 'web', ${inst.id}, ${t.id}) returning project_id as id`;
			ids[`${slug}web`] = String(p.id);
		}
		// Ana runs acme, Bo is in it, Cy runs beta, and Di is in neither.
		await sql!`insert into tenant_membership (tenant_id, account_id, role) values
			(${ids.acme}, ${ids.ana}, 'admin'), (${ids.acme}, ${ids.bo}, 'member'),
			(${ids.beta}, ${ids.cy}, 'admin')`;
		S = await import('./slack.ts');
	});
	beforeEach(async () => {
		calls = [];
		slack = {
			'oauth.v2.access': () => ({
				access_token: 'xoxb-1',
				bot_user_id: 'B1',
				team: { id: 'T1', name: 'Acme Slack' }
			}),
			'openid.connect.token': () => ({ access_token: 'xoxp-me' }),
			'conversations.open': (c) => ({ channel: { id: `D-${c.params.users}` } }),
			'chat.postMessage': () => ({}),
			'auth.revoke': () => ({})
		};
		vi.stubGlobal('fetch', async (to: string, init: RequestInit) => {
			const method = to.replace('https://slack.com/api/', '');
			const auth = new Headers(init.headers).get('authorization');
			const body = String(init.body);
			expect(new Headers(init.headers).get('content-type')).toBe(
				'application/x-www-form-urlencoded'
			);
			const params: Record<string, unknown> = Object.fromEntries(new URLSearchParams(body));
			if (typeof params.blocks === 'string') params.blocks = JSON.parse(params.blocks);
			const c = { method, token: auth?.replace('Bearer ', '') ?? null, params };
			calls.push(c);
			const answer = slack[method];
			if (!answer) return Response.json({ ok: false, error: 'unknown_method' });
			const a = answer(c);
			return Response.json('error' in a ? { ok: false, ...a } : { ok: true, ...a });
		});
		await sql!`delete from slack_link`;
		await sql!`delete from slack_installation`;
		await sql!`delete from audit_entry`;
	});
	afterAll(async () => {
		vi.unstubAllGlobals();
		await sql?.end();
	});

	it('is added by a team admin, keeping the token encrypted', async () => {
		expect(await install('ana')).toMatchObject({ ok: true });
		const exchange = calls.find((c) => c.method === 'oauth.v2.access')!;
		expect(exchange.params).toMatchObject({
			client_id: 'cid',
			client_secret: 'csecret',
			redirect_uri: `${O}/slack/installed`
		});
		const [row] = await sql!`select * from slack_installation`;
		expect(row).toMatchObject({ slack_team_id: 'T1', slack_team_name: 'Acme Slack', origin: O });
		expect(row.bot_token_enc).not.toContain('xoxb');
		const [a] = await sql!`select action from audit_entry`;
		expect(a.action).toBe('tenant.slack_app.added');
		expect(await S.slackApp(ids.acme)).toEqual({
			workspace: 'Acme Slack',
			lastError: null,
			linked: 0
		});
	});

	it('isn’t added by someone else’s trip, a member, or an old one', async () => {
		const u = S.installUrl(ids.acme, ids.ana, O);
		expect(await S.finishInstall(ids.bo, back(u), O)).toMatchObject({ ok: false });
		expect(await S.finishInstall(ids.bo, back(S.installUrl(ids.acme, ids.bo, O)), O)).toEqual({
			ok: false,
			reason: 'Only an admin of the team can add Slack to it.'
		});
		const old = S.installUrl(ids.acme, ids.ana, O, Date.now() - 20 * 60_000);
		expect(await S.finishInstall(ids.ana, back(old), O)).toMatchObject({ ok: false });
		const forged = back(u);
		const state = forged.get('state')!;
		forged.set('state', `${state[0] === 'A' ? 'B' : 'A'}${state.slice(1)}`);
		expect(await S.finishInstall(ids.ana, forged, O)).toMatchObject({ ok: false });
		expect(calls).toEqual([]);
		expect(await sql!`select 1 from slack_installation`).toHaveLength(0);
	});

	it('links a person only to a workspace one of their teams added', async () => {
		expect(await link('bo', 'U-BO')).toMatchObject({ ok: false });
		await install('ana');
		expect(await link('di', 'U-DI')).toMatchObject({ ok: false });
		expect(await link('bo', 'U-BO')).toMatchObject({ ok: true });
		expect(calls.find((c) => c.method === 'openid.connect.userInfo')!.token).toBe('xoxp-me');
		expect(await S.slackLinks(ids.bo)).toEqual({
			links: [{ team: 'T1', workspace: 'Acme Slack', digest: true }],
			canLink: true
		});
		// The same Slack account linked by someone else is theirs now, not Bo's.
		expect(await link('ana', 'U-BO')).toMatchObject({ ok: true });
		expect((await S.slackLinks(ids.bo))!.links).toEqual([]);
	});

	it('sends each linked person what waits on them, once a day', async () => {
		await install('ana');
		await link('ana', 'U-ANA');
		await link('bo', 'U-BO');
		await sql!`insert into project_membership (account_id, project_id, role) values (${ids.bo}, ${ids.acmeweb}, 'viewer')`;
		expect(await S.sendSlackDigests()).toEqual({ sent: 2, failed: 0, left: 0 });
		const to = posted().map((c) => c.params.channel);
		expect(to.sort()).toEqual(['D-U-ANA', 'D-U-BO']);
		expect(posted().every((c) => c.token === 'xoxb-1')).toBe(true);
		expect(JSON.stringify(posted()[0].params.blocks)).toContain(`|W${ids.acmeweb}>`);
		calls = [];
		expect(await S.sendSlackDigests()).toEqual({ sent: 0, failed: 0, left: 0 });
		await sql!`delete from project_membership where account_id = ${ids.bo}`;
	});

	it('leaves out teams that didn’t add that workspace, and people who left', async () => {
		await install('ana');
		await install('cy', ids.beta);
		await link('cy', 'U-CY');
		await sql!`insert into tenant_membership (tenant_id, account_id, role) values (${ids.acme}, ${ids.cy}, 'member')`;
		await sql!`update slack_installation set slack_team_id = 'T2' where tenant_id = ${ids.acme}`;
		await S.sendSlackDigests();
		const sent = JSON.stringify(posted().map((c) => c.params.blocks));
		expect(sent).toContain(`|W${ids.betaweb}>`);
		expect(sent).not.toContain(`|W${ids.acmeweb}>`);
		await sql!`delete from tenant_membership where tenant_id = ${ids.acme} and account_id = ${ids.cy}`;
		// Di joins beta, links, and leaves: nothing more goes to Di.
		await sql!`insert into tenant_membership (tenant_id, account_id, role) values (${ids.beta}, ${ids.di}, 'member')`;
		await link('di', 'U-DI');
		await sql!`delete from tenant_membership where tenant_id = ${ids.beta} and account_id = ${ids.di}`;
		calls = [];
		await S.sendSlackDigests();
		expect(posted().map((c) => c.params.channel)).not.toContain('D-U-DI');
	});

	it('sends nothing to someone who turned it off or unlinked', async () => {
		await install('ana');
		await link('ana', 'U-ANA');
		await link('bo', 'U-BO');
		await S.setSlackDigest(ids.ana, 'T1', false);
		await S.unlinkSlack(ids.bo, 'T1');
		expect(await S.sendSlackDigests()).toMatchObject({ sent: 0 });
	});

	it('gives the day back when Slack refuses, and forgets a workspace that removed the app', async () => {
		await install('ana');
		await link('ana', 'U-ANA');
		slack['chat.postMessage'] = () => ({ error: 'ratelimited' });
		expect(await S.sendSlackDigests()).toMatchObject({ sent: 0, failed: 1 });
		expect((await S.slackApp(ids.acme))!.lastError).toBe('ratelimited');
		const [l] = await sql!`select digest_sent_on from slack_link`;
		expect(l.digest_sent_on).toBeNull();
		slack['chat.postMessage'] = () => ({ error: 'token_revoked' });
		await S.sendSlackDigests();
		const kept = await sql!<{ outcome: string }[]>`
			select outcome from communication_log order by communication_log_id desc limit 2`;
		expect(kept.map((r) => r.outcome)).toEqual(['refused', 'failed']);
		expect(await sql!`select 1 from slack_installation where deleted_at is null`).toHaveLength(0);
		const [a] =
			await sql!`select data_json from audit_entry where action = 'tenant.slack_app.removed'`;
		expect(a.data_json).toMatchObject({ by: 'Slack' });
	});

	it('takes the app out of the old workspace when a team moves to another', async () => {
		await install('ana');
		slack['oauth.v2.access'] = () => ({
			access_token: 'xoxb-2',
			team: { id: 'T2', name: 'Other Slack' }
		});
		await install('ana');
		const revoked = calls.filter((c) => c.method === 'auth.revoke');
		expect(revoked.map((c) => c.token)).toEqual(['xoxb-1']);
		expect((await S.slackApp(ids.acme))!.workspace).toBe('Other Slack');
	});

	it('keeps the token of another team in the same workspace when one disconnects', async () => {
		await install('ana');
		await install('cy', ids.beta);
		await S.removeInstall(ids.acme, ids.ana);
		expect(calls.some((c) => c.method === 'auth.revoke')).toBe(false);
		await S.removeInstall(ids.beta, ids.cy);
		expect(calls.filter((c) => c.method === 'auth.revoke')).toHaveLength(1);
	});
});
