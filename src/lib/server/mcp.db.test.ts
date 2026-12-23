// The MCP server's tokens and endpoint (PM41), against a real Postgres. Skipped unless
// TEST_DATABASE_URL names a database this test may wipe. The projects' states are made up here: how
// they are read is tested elsewhere.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { freshSchema, testSql } from './test-database.ts';

const sql = testSql('mcp');
vi.mock('./db.ts', () => ({ db: () => sql }));
const later: Promise<unknown>[] = [];
vi.mock('@vercel/functions', () => ({ waitUntil: (p: Promise<unknown>) => later.push(p) }));
vi.mock('./project-state.ts', () => ({
	loadProjectState: async (id: string) => ({
		name: id,
		items: [],
		done: [],
		epics: [],
		hasBacklog: false
	})
}));
vi.mock('./digest.ts', () => ({ projectDigest: async () => null }));
let githubAnswers: true | 'down' | 'expired' = true;
let refreshes = 0;
/** The repositories GitHub says the person can read, by GitHub's own number. */
let readable: number[] = [];
vi.mock('./user-token.ts', () => {
	class ReauthRequired extends Error {}
	return {
		ReauthRequired,
		userClient: () => ({
			rest: async () => {
				refreshes++;
				await new Promise((r) => setTimeout(r, 20));
				if (githubAnswers === 'down') throw new Error('GitHub is down');
				if (githubAnswers === 'expired') throw new ReauthRequired();
				const repositories = readable.map((id) => ({ id, permissions: { pull: true } }));
				return { body: { repositories }, next: null };
			}
		})
	};
});

describe.skipIf(!sql)('the MCP server', () => {
	let M: typeof import('./mcp.ts');
	let T: typeof import('./access-tokens.ts');
	let Members: typeof import('./members.ts');
	let ana: string;
	let bo: string;
	let team: string;
	let web: string;

	const ask = async (token: string, tool = 'list_projects', now?: number) =>
		M.mcp({
			now,
			headers: { version: null, method: null, name: null },
			authorization: `Bearer ${token}`,
			body: JSON.stringify({
				jsonrpc: '2.0',
				id: 1,
				method: 'tools/call',
				params: { name: tool, arguments: {} }
			}),
			origin: 'https://pm.test'
		});
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	const given = async (token: string): Promise<any> => {
		const r = await ask(token);
		expect(r.status).toBe(200);
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		return (r.body as any).result.structuredContent;
	};
	const made = async (who = bo) => {
		const r = await T.createToken(who, team, 'laptop');
		if (!r.ok) throw new Error(r.problem.code);
		return r.token;
	};

	beforeAll(async () => {
		await freshSchema('mcp', sql!);
		M = await import('./mcp.ts');
		T = await import('./access-tokens.ts');
		Members = await import('./members.ts');
	});
	afterAll(() => sql?.end());

	beforeEach(async () => {
		githubAnswers = true;
		refreshes = 0;
		readable = [1];
		await sql!`truncate access_token_request, access_token, project, installation, tenant_setting, tenant, account cascade`;
		await sql!`update feature_flag set enabled = true where key = 'mcp'`;
		const person = async (n: number, login: string) =>
			(
				await sql!`insert into account (github_id, github_login, name) values (${n}, ${login}, ${login})
					returning account_id as id`
			)[0].id as string;
		ana = await person(1, 'ana');
		bo = await person(2, 'bo');
		team = (
			await sql!`insert into tenant (slug, name) values ('acme', 'Acme') returning tenant_id as id`
		)[0].id;
		await sql!`insert into tenant_setting (tenant_id, access) values (${team}, 'managed')`;
		await sql!`insert into tenant_membership (tenant_id, account_id, role) values
			(${team}, ${ana}, 'admin'), (${team}, ${bo}, 'member')`;
		const [i] =
			await sql!`insert into installation (github_installation_id, tenant_id, github_account_login)
			values (99, ${team}, 'acme') returning installation_id as id`;
		web = (
			await sql!`insert into project (github_repo_id, owner, repo, installation_id, tenant_id)
				values (1, 'acme', 'web', ${i.id}, ${team}) returning project_id as id`
		)[0].id;
		await sql!`insert into project_membership (account_id, project_id, role) values (${bo}, ${web}, 'viewer')`;
	});

	it('answers its owner with what they may view, and keeps only the hash', async () => {
		const token = await made();
		expect((await given(token)).projects.map((p: { project: string }) => p.project)).toEqual([
			'web'
		]);
		const [row] = await sql!`select token_hash from access_token`;
		expect(row.token_hash).not.toContain(token.slice(4));
		expect(await sql!`select method, tool, status, row_count from access_token_request`).toEqual([
			{ method: 'tools/call', tool: 'list_projects', status: 200, row_count: 1 }
		]);
	});

	it('takes removal from a project into account on the next call', async () => {
		const token = await made();
		await sql!`update project_membership set deleted_at = now() where account_id = ${bo}`;
		expect((await given(token)).projects).toEqual([]);
	});

	it('refuses no token, a wrong one and a revoked one alike', async () => {
		const token = await made();
		expect((await ask('pmm_nothing')).status).toBe(401);
		const [{ id }] = await sql!`select access_token_id as id from access_token`;
		await T.revokeToken(team, ana, id, ana);
		expect((await ask(token)).status).toBe(200);
		await T.revokeToken(team, bo, id, bo);
		expect((await ask(token)).status).toBe(401);
		expect((await sql!`select name from access_token`)[0].name).toBeNull();
	});

	it('is refused where the plan has no agent access', async () => {
		const token = await made();
		await sql!`update feature_flag set enabled = false where key = 'mcp'`;
		expect(await ask(token)).toMatchObject({ status: 403, code: 'mcp.off' });
		expect(await T.createToken(bo, team, 'another')).toMatchObject({ ok: false });
	});

	it('gives a person five live tokens, and none for a team they are not in', async () => {
		for (let n = 0; n < 5; n++) await made();
		expect(await T.createToken(bo, team, 'six')).toMatchObject({
			problem: { code: 'mcp.too_many_tokens' }
		});
		const [out] =
			await sql!`insert into account (github_id, github_login, name) values (3, 'cy', 'cy') returning account_id as id`;
		expect(await T.createToken(out.id, team, 'x')).toMatchObject({
			problem: { code: 'mcp.no_team' }
		});
	});

	it('revokes a person’s tokens when they leave the team', async () => {
		const token = await made();
		expect((await Members.removeMember(team, ana, bo)).ok).toBe(true);
		await sql!`update tenant_membership set deleted_at = null where account_id = ${bo}`;
		expect((await ask(token)).status).toBe(401);
	});

	it('stops at the limit, and does not record what it refuses', async () => {
		const token = await made();
		const [{ id }] = await sql!`select access_token_id as id from access_token`;
		await sql!`insert into access_token_request (access_token_id, method, status)
			select ${id}, 'tools/list', 200 from generate_series(1, 60)`;
		expect((await ask(token)).status).toBe(429);
		expect((await sql!`select count(*)::int as n from access_token_request`)[0].n).toBe(60);
	});

	describe('a team whose roles come from GitHub', () => {
		beforeEach(async () => {
			await sql!`update tenant_setting set access = 'github' where tenant_id = ${team}`;
			await sql!`update project_membership set source = 'github' where account_id = ${bo}`;
		});

		it('waits for a read of GitHub when the last is missing or old, then not again', async () => {
			const token = await made();
			expect((await given(token)).projects).toHaveLength(1);
			expect(refreshes).toBe(1);
			await given(token);
			expect(refreshes).toBe(1);
		});

		it('leaves out what GitHub gave when it cannot be asked, and says so', async () => {
			const token = await made();
			githubAnswers = 'down';
			const out = await given(token);
			expect(out.projects).toEqual([]);
			expect(out.leftOut).toContain('Sign in');
		});

		it('loses on the next read what GitHub has taken away', async () => {
			const token = await made();
			readable = [];
			expect((await given(token)).projects).toEqual([]);
			expect(
				await sql!`select 1 from project_membership where account_id = ${bo} and deleted_at is null`
			).toEqual([]);
		});

		it('reads once for calls made together, and waits before trying a failed read again', async () => {
			const token = await made();
			githubAnswers = 'down';
			await Promise.all([given(token), given(token), given(token)]);
			await given(token);
			expect(refreshes).toBe(1);
			const later = Date.now() + M.RETRY_AFTER_MS + 1000;
			await ask(token, 'list_projects', later);
			expect(refreshes).toBe(2);
		});

		it('does not record an expired sign-in as a failed job', async () => {
			const token = await made();
			await sql!`delete from job_run`;
			githubAnswers = 'expired';
			await given(token);
			expect(await sql!`select 1 from job_run where kind = 'github roles'`).toEqual([]);
		});
	});

	it('never gives another team’s project, or one hidden from the person', async () => {
		const [other] =
			await sql!`insert into tenant (slug, name) values ('rival', 'Rival') returning tenant_id as id`;
		await sql!`insert into tenant_setting (tenant_id, access) values (${other.id}, 'managed')`;
		await sql!`insert into tenant_membership (tenant_id, account_id, role) values (${other.id}, ${bo}, 'admin')`;
		const [i] =
			await sql!`insert into installation (github_installation_id, tenant_id, github_account_login)
			values (100, ${other.id}, 'rival') returning installation_id as id`;
		await sql!`insert into project (github_repo_id, owner, repo, installation_id, tenant_id)
			values (2, 'rival', 'theirs', ${i.id}, ${other.id})`;
		const [mine] =
			await sql!`select installation_id as id from installation where tenant_id = ${team}`;
		await sql!`insert into project (github_repo_id, owner, repo, installation_id, tenant_id)
			values (3, 'acme', 'hidden', ${mine.id}, ${team})`;
		const token = await made();
		expect((await given(token)).projects.map((p: { project: string }) => p.project)).toEqual([
			'web'
		]);
	});

	it('records what it turns away, without the caller’s own words', async () => {
		const token = await made();
		const send = (body: string) =>
			M.mcp({
				headers: { version: null, method: null, name: null },
				authorization: `Bearer ${token}`,
				body,
				origin: 'https://pm.test'
			});
		await send('not json');
		await send(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'secrets/read' }));
		await send(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }));
		expect(
			await sql!`select method, status from access_token_request order by access_token_request_id`
		).toEqual([
			{ method: 'refused', status: 400 },
			{ method: 'refused', status: 200 },
			{ method: 'notification', status: 202 }
		]);
	});

	it('clears a revoked label and an erased person’s from the rows and logs', async () => {
		await made();
		await sql!`update account set deleted_at = now() where account_id = ${bo}`;
		const [l] = await sql!`insert into erasure_ledger (account_id) values (${bo})
			returning erasure_ledger_id as id`;
		await sql!`select projectmagic_log.erase_account(${l.id})`;
		expect((await sql!`select name, deleted_at from access_token`)[0]).toMatchObject({
			name: null
		});
		expect(
			await sql!`select name from projectmagic_log.access_token_log
				where account_id = ${bo} and name is not null`
		).toEqual([]);
	});
});
