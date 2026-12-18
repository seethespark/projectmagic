// People with no GitHub account (PM70), against a real Postgres, with Postmark answered here. Skipped
// unless TEST_DATABASE_URL names a database this test may wipe, as in ops.db.test.ts.
import { readdirSync, readFileSync } from 'node:fs';
import postgres from 'postgres';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { can, type Project } from '#lib/core/access.ts';

const url = process.env.TEST_DATABASE_URL;
const sql = url
	? postgres(url, {
			prepare: false,
			max: 4,
			onnotice: () => {},
			connection: { search_path: 'email_people_test' }
		})
	: null;
vi.mock('./db.ts', () => ({ db: () => sql }));
vi.mock('@vercel/functions', () => ({ waitUntil: () => {} }));
vi.mock('$app/env/private', () => ({
	SESSION_SECRET: 's',
	POSTMARK_SERVER_TOKEN: 'token',
	EMAIL_FROM: undefined,
	BILLING_PROVIDER: undefined,
	INFERENCE_DAILY_TOKEN_LIMIT: 50000,
	TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64')
}));

let sent: { To: string; Subject: string; TextBody: string; HtmlBody: string }[] = [];
let refuse: { status: number; code: number } | null = null;
const O = 'https://pm.test';
const tokenIn = (kind: string) =>
	sent.at(-1)!.TextBody.match(new RegExp(`${O}/${kind}/(\\S+)`))![1];

describe.skipIf(!sql)('people with no GitHub account', () => {
	let P: typeof import('./email-people.ts');
	let M: typeof import('./members.ts');
	let T: typeof import('./tenants.ts');
	let U: typeof import('./users.ts');
	let A: typeof import('./project-access.ts');
	const ids: Record<string, string> = {};
	const team = (emailMembers = true) => ({ id: ids.tenant, name: 'Acme', emailMembers });
	const invite = (
		email = 'pat@x.test',
		roles: Record<string, 'viewer' | 'editor'> = { [ids.web]: 'viewer' }
	) => P.inviteByEmail(team(), ids.ana, email, roles, O);
	const join = async (email = 'pat@x.test', name = 'Pat Lee') => {
		expect(await invite(email)).toEqual({ ok: true });
		const r = await P.acceptByEmail(tokenIn('invite'), name);
		if (!r.ok) throw new Error(r.problem.code);
		return r.userId;
	};
	/** What can() says for them, as a request would work it out. */
	const may = async (userId: string, action: Parameters<typeof can>[1], project: string) => {
		const found = (await U.sessionUser(userId))!;
		const [tenant] = await T.tenantsOf(userId);
		const p: Project = { id: project, tenantId: ids.tenant, hidden: false };
		return can(found.user, action, { tenant, project: p, memberships: found.memberships });
	};

	beforeAll(async () => {
		await sql!.unsafe(
			'drop schema if exists email_people_test cascade; create schema email_people_test'
		);
		for (const f of readdirSync('migrations').sort())
			await sql!.unsafe(readFileSync(`migrations/${f}`, 'utf8'));
		const [u] = await sql!`insert into app_user (github_id, github_login)
			values (1, 'ana') returning id`;
		ids.ana = String(u.id);
		const [t] = await sql!`insert into tenant (slug, name, status)
			values ('acme', 'Acme', 'active') returning id`;
		ids.tenant = String(t.id);
		await sql!`insert into tenant_member (tenant_id, user_id, role) values (${t.id}, ${u.id}, 'admin')`;
		await sql!`insert into installation (id, tenant_id, account_login) values (99, ${t.id}, 'acme')`;
		for (const [n, repo] of ['web', 'secret'].entries()) {
			const [p] =
				await sql!`insert into project (github_repo_id, owner, repo, installation_id, tenant_id)
				values (${n + 10}, 'acme', ${repo}, 99, ${t.id}) returning id`;
			ids[repo] = String(p.id);
		}
		[P, M, T, U, A] = await Promise.all([
			import('./email-people.ts'),
			import('./members.ts'),
			import('./tenants.ts'),
			import('./users.ts'),
			import('./project-access.ts')
		]);
	});
	beforeEach(async () => {
		sent = [];
		refuse = null;
		vi.stubGlobal('fetch', async (_: string, init: RequestInit) => {
			if (refuse)
				return Response.json({ ErrorCode: refuse.code, Message: 'no' }, { status: refuse.status });
			sent.push(JSON.parse(String(init.body)));
			return Response.json({ ErrorCode: 0 });
		});
		await sql!`delete from invitation`;
		await sql!`delete from app_user where login_email is not null`;
		await P.setEmailMembers(ids.tenant, ids.ana, true);
	});
	afterAll(async () => {
		vi.unstubAllGlobals();
		await sql?.end();
	});

	it('is off until an admin turns it on', async () => {
		await sql!`delete from tenant_setting`;
		expect((await T.tenantsOf(ids.ana))[0].emailMembers).toBe(false);
		expect(await P.inviteByEmail(team(false), ids.ana, 'pat@x.test', {}, O)).toMatchObject({
			ok: false
		});
		expect(sent).toHaveLength(0);
	});

	it('lets someone join from the link in their email, and see only what they were given', async () => {
		const pat = await join();
		expect(sent[0].To).toBe('pat@x.test');
		const { user } = (await U.sessionUser(pat))!;
		expect(user).toMatchObject({ githubId: null, githubLogin: null, label: 'Pat Lee' });
		expect(await may(pat, 'view', ids.web)).toBe(true);
		expect(await may(pat, 'view', ids.secret)).toBe(false);
		expect(await may(pat, 'edit', ids.web)).toBe(false);
	});

	it.each(['viewer', 'editor'] as const)(
		'keeps a project nobody gave them closed when the team’s default is %s',
		async (role) => {
			const pat = await join();
			await A.setAccessMode(ids.tenant, ids.ana, 'managed', role);
			expect(await may(pat, 'view', ids.web)).toBe(true);
			expect(await may(pat, 'view', ids.secret)).toBe(false);
			const rows = await A.projectAccess(ids.tenant, ids.secret, 'managed', role, true);
			expect(rows.find((r) => r.userId === pat)).toMatchObject({ role: 'none', source: 'none' });
			await A.setAccessMode(ids.tenant, ids.ana, 'github', 'none');
		}
	);

	it('holds them to the backlog, and never an admin, whatever the rows say', async () => {
		const pat = await join();
		await sql!`update membership set role = 'maintainer' where user_id = ${pat}`;
		await sql!`update tenant_member set role = 'admin' where user_id = ${pat}`;
		expect(await may(pat, 'edit', ids.web)).toBe(true);
		for (const a of ['edit-files', 'accept', 'merge', 'hide', 'manage-members'] as const)
			expect(await may(pat, a, ids.web), a).toBe(false);
		// An admin row doesn't open the projects they weren't given, nor the team's pages.
		expect(await may(pat, 'view', ids.secret)).toBe(false);
		expect(await may(pat, 'tenant.members', ids.web)).toBe(false);
	});

	it('refuses to give them more from the pages', async () => {
		const pat = await join();
		expect(await M.setMemberRole(ids.tenant, ids.ana, pat, 'admin')).toMatchObject({ ok: false });
		expect(await A.setProjectRole(ids.tenant, ids.ana, ids.web, pat, 'maintainer')).toMatchObject({
			ok: false
		});
		expect(
			await P.inviteByEmail(team(), ids.ana, 'q@x.test', { [ids.web]: 'maintainer' }, O)
		).toMatchObject({ ok: false });
	});

	it('lets them accept only when an admin says so, apart from editing', async () => {
		const pat = await join();
		const set = (role: 'viewer' | 'editor', accept?: boolean) =>
			A.setProjectRole(ids.tenant, ids.ana, ids.web, pat, role, accept);
		expect(await set('viewer', true)).toMatchObject({ ok: false });
		await set('editor');
		expect([await may(pat, 'edit', ids.web), await may(pat, 'accept', ids.web)]).toEqual([
			true,
			false
		]);
		await set('editor', true);
		expect(await may(pat, 'accept', ids.web)).toBe(true);
		expect(await may(pat, 'accept', ids.secret)).toBe(false);
		// Changing the role takes it away again.
		await set('viewer');
		await set('editor');
		expect(await may(pat, 'accept', ids.web)).toBe(false);
	});

	it('shuts them out as soon as the team turns it off', async () => {
		const pat = await join();
		await P.setEmailMembers(ids.tenant, ids.ana, false);
		expect(await may(pat, 'view', ids.web)).toBe(false);
		expect(await may(pat, 'tenant.view', ids.web)).toBe(false);
		const rows = await A.projectAccess(ids.tenant, ids.web, 'github', 'none', false);
		expect(rows.find((r) => r.userId === pat)).toMatchObject({ role: 'none', byEmail: true });
	});

	it('spends an invitation once, and forgets the address', async () => {
		await join();
		expect(await P.acceptByEmail(tokenIn('invite'), 'Mallory')).toMatchObject({ ok: false });
		const [i] = await sql!`select email, accepted_at from invitation`;
		expect(i).toMatchObject({ email: null, accepted_at: expect.any(Date) });
		const logs = await sql!`select target, data_json from audit_log`;
		expect(JSON.stringify(logs)).not.toContain('pat@x.test');
	});

	it('accepts once when two tabs do it together', async () => {
		await invite();
		const t = tokenIn('invite');
		const both = await Promise.all([P.acceptByEmail(t, 'Pat'), P.acceptByEmail(t, 'Pat')]);
		expect(both.filter((r) => r.ok)).toHaveLength(1);
	});

	it('is not for someone else who signs in by email', async () => {
		const sam = await join('sam@x.test', 'Sam\u202e Hill');
		expect((await U.sessionUser(sam))!.user.label).toBe('Sam Hill');
		await invite();
		const i = (await M.invitationByToken(tokenIn('invite')))!;
		const me = { id: sam, githubId: null, loginEmail: 'sam@x.test' };
		expect(await M.acceptInvitation(me, i.id)).toMatchObject({ ok: false });
		expect(await M.tenantInvitations(ids.tenant)).toHaveLength(1);
	});

	it('makes no account when they can’t join', async () => {
		await invite();
		const t = tokenIn('invite');
		expect(await P.acceptByEmail(t, ' ')).toMatchObject({ ok: false });
		await P.setEmailMembers(ids.tenant, ids.ana, false);
		expect(await P.acceptByEmail(t, 'Pat Lee')).toMatchObject({ ok: false });
		expect(await P.knownByEmail('pat@x.test')).toBe(false);
	});

	it('brings the same person back for a second team, whatever the capitals', async () => {
		const pat = await join();
		const [t] =
			await sql!`insert into tenant (slug, name, status) values ('two', 'Two', 'active') returning id`;
		await P.setEmailMembers(String(t.id), ids.ana, true);
		await P.inviteByEmail(
			{ id: String(t.id), name: 'Two', emailMembers: true },
			ids.ana,
			'Pat@X.test',
			{},
			O
		);
		expect(await P.acceptByEmail(tokenIn('invite'), '')).toEqual({ ok: true, userId: pat });
		await sql!`delete from tenant where id = ${t.id}`;
	});

	it('lets someone with a GitHub account take it, without touching their GitHub roles', async () => {
		const [u] =
			await sql!`insert into app_user (github_id, github_login) values (7, 'gil') returning id`;
		const gil = { id: String(u.id), githubId: '7', loginEmail: null };
		await invite();
		const i = (await M.invitationByToken(tokenIn('invite')))!;
		// Without the link, an invitation to an address isn't theirs to take.
		expect(await M.acceptInvitation(gil, i.id)).toMatchObject({ ok: false });
		expect(await M.acceptInvitation(gil, i.id, true)).toMatchObject({ ok: true });
		expect(await sql!`select 1 from membership where user_id = ${u.id}`).toHaveLength(0);
		await sql!`delete from app_user where id = ${u.id}`;
	});

	it('limits invitations, and takes back one that can’t be delivered', async () => {
		refuse = { status: 422, code: 406 };
		expect(await invite('bad@x.test')).toMatchObject({ ok: false });
		expect(await M.tenantInvitations(ids.tenant)).toHaveLength(0);
		refuse = null;
		for (let n = 1; n < 10; n++) expect(await invite(`p${n}@x.test`)).toEqual({ ok: true });
		expect(await invite('p10@x.test')).toMatchObject({ ok: false });
		expect(sent).toHaveLength(9);
	});

	it('keeps a team’s name from carrying a link to a stranger', async () => {
		for (const name of ['Win at evil.example', 'http://evil', 'a@b'])
			await P.inviteByEmail({ ...team(), name }, ids.ana, 'pat@x.test', {}, O);
		for (const m of sent) expect(m.TextBody + m.HtmlBody + m.Subject).not.toMatch(/evil|a@b/);
	});

	describe('signing in', () => {
		const ask = (email = 'pat@x.test') => P.sendSignIn(email, '/p/web', O);

		it('works once, from the link', async () => {
			const pat = await join();
			await ask('PAT@x.test');
			const t = tokenIn('signin/email');
			// Looking, as a mail scanner would, doesn't spend it.
			expect(await P.readSignIn(t)).toEqual({ name: 'Pat Lee' });
			const both = await Promise.all([P.useSignIn(t), P.useSignIn(t)]);
			expect(both.filter(Boolean)).toEqual([{ userId: pat, next: '/p/web' }]);
			expect(await P.readSignIn(t)).toBeNull();
		});

		it('sends nothing to an address nobody has, or that only a GitHub account gave', async () => {
			await sql!`insert into user_email (user_id, email, confirmed_at) values (${ids.ana}, 'ana@x.test', now())`;
			await ask('nobody@x.test');
			await ask('ana@x.test');
			expect(sent).toHaveLength(0);
		});

		it('refuses a link that is old, or whose person is disabled', async () => {
			const pat = await join();
			await ask();
			const t = tokenIn('signin/email');
			await sql!`update app_user set disabled_at = now() where id = ${pat}`;
			expect(await P.useSignIn(t)).toBeNull();
			await sql!`update app_user set disabled_at = null where id = ${pat}`;
			await sql!`update sign_in_link set expires_at = now() - interval '1 second'`;
			expect(await P.useSignIn(t)).toBeNull();
		});

		it('is limited to one a minute and five an hour', async () => {
			await join();
			sent = [];
			await Promise.all([ask(), ask()]);
			expect(sent).toHaveLength(1);
			for (let n = 0; n < 6; n++) {
				await sql!`update sign_in_link set created_at = created_at - interval '2 minutes'`;
				await ask();
			}
			expect(sent).toHaveLength(5);
		});
	});

	it('forgets the address of an invitation nobody took', async () => {
		await invite();
		await sql!`update invitation set expires_at = now() - interval '1 day'`;
		await P.tidyEmailPeople();
		expect((await sql!`select email from invitation`)[0].email).toBeNull();
	});
});
