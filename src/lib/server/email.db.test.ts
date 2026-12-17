// A person's email address and the daily digest (PM44), against a real Postgres, with Postmark
// answered here. Skipped unless TEST_DATABASE_URL names a database this test may wipe, as in
// ops.db.test.ts.
import { readdirSync, readFileSync } from 'node:fs';
import postgres from 'postgres';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const url = process.env.TEST_DATABASE_URL;
const sql = url
	? postgres(url, {
			prepare: false,
			max: 4,
			onnotice: () => {},
			connection: { search_path: 'email_test' }
		})
	: null;
vi.mock('./db.ts', () => ({ db: () => sql }));
vi.mock('@vercel/functions', () => ({ waitUntil: () => {} }));
vi.mock('$app/env/private', () => ({
	SESSION_SECRET: 's',
	POSTMARK_SERVER_TOKEN: 'token',
	EMAIL_FROM: undefined,
	GITHUB_APP_ID: '1',
	GITHUB_APP_PRIVATE_KEY: 'k',
	GITHUB_WEBHOOK_SECRET: 's',
	CRON_SECRET: 'x',
	TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64')
}));
// One item waits in every project, except one that can't be read.
let unreadable = '';
vi.mock('./project-state.ts', () => ({
	loadProjectState: async (id: string) => {
		if (id === unreadable) throw new Error('bad cache');
		return {
			name: `project ${id}`,
			hasBacklog: true,
			items: [{ id: `W${id}`, titleText: 'T', status: 'built', waiting: 'the check' }]
		};
	}
}));
vi.mock('./delivery.ts', () => ({ loadEvents: async () => ({ changes: [] }) }));

interface Sent {
	To: string;
	From: string;
	TextBody: string;
	Headers: { Name: string; Value: string }[];
}
let sent: Sent[] = [];
let answer: (m: Sent) => Response;
const ok = () => Response.json({ ErrorCode: 0, Message: 'OK' });
const refuse = (status: number, ErrorCode: number) =>
	Response.json({ ErrorCode, Message: 'no' }, { status });

const O = 'https://pm.test';
const token = (kind: string, m: Sent) =>
	m.TextBody.match(new RegExp(`${O}/email/${kind}/(\\S+)`))![1];

describe.skipIf(!sql)('email', () => {
	let E: typeof import('./email.ts');
	let digests: typeof import('./email-digest.ts').sendEmailDigests;
	const ids: Record<string, string> = {};
	const user = (login: string) => ({ id: ids[login], githubLogin: login });
	const confirmed = async (login: string) => {
		await E.setEmail(user(login), `${login}@x.test`, O);
		expect(await E.useEmailLink('confirm', token('confirm', sent.at(-1)!))).toBe(true);
		sent = [];
	};

	beforeAll(async () => {
		await sql!.unsafe('drop schema if exists email_test cascade; create schema email_test');
		for (const f of readdirSync('migrations').sort())
			await sql!.unsafe(readFileSync(`migrations/${f}`, 'utf8'));
		for (const [n, login] of ['ana', 'bo', 'cy', 'di'].entries()) {
			const [u] = await sql!`insert into app_user (github_id, github_login)
				values (${n + 1}, ${login}) returning id`;
			ids[login] = String(u.id);
		}
		const [t] = await sql!`insert into tenant (slug, name, status)
			values ('acme', 'Acme', 'active') returning id`;
		ids.tenant = String(t.id);
		await sql!`insert into installation (id, tenant_id, account_login) values (99, ${t.id}, 'acme')`;
		for (const [n, repo] of ['web', 'secret'].entries()) {
			const [p] =
				await sql!`insert into project (github_repo_id, owner, repo, installation_id, tenant_id)
				values (${n + 10}, 'acme', ${repo}, 99, ${t.id}) returning id`;
			ids[repo] = String(p.id);
		}
		// Ana runs the team, Bo can open only web, Cy nothing, and Di isn't in it.
		await sql!`insert into tenant_member (tenant_id, user_id, role) values
			(${t.id}, ${ids.ana}, 'admin'), (${t.id}, ${ids.bo}, 'member'), (${t.id}, ${ids.cy}, 'member')`;
		await sql!`insert into membership (user_id, project_id, role) values (${ids.bo}, ${ids.web}, 'viewer')`;
		E = await import('./email.ts');
		digests = (await import('./email-digest.ts')).sendEmailDigests;
	});
	beforeEach(async () => {
		sent = [];
		answer = ok;
		vi.stubGlobal('fetch', async (to: string, init: RequestInit) => {
			expect(to).toBe('https://api.postmarkapp.com/email');
			const m = JSON.parse(String(init.body)) as Sent;
			const r = answer(m);
			if (r.ok) sent.push(m);
			return r;
		});
		await sql!`delete from user_email`;
		await sql!`update app_user set disabled_at = null`;
		await sql!`update tenant set status = 'active'`;
	});
	afterAll(async () => {
		vi.unstubAllGlobals();
		await sql?.end();
	});

	it('sends only the confirmation until the address is confirmed', async () => {
		expect(await E.setEmail(user('ana'), 'ana@x.test', O)).toMatchObject({ ok: true });
		expect(sent).toHaveLength(1);
		expect(sent[0].From).toBe('Project Magic <notifications@projectmagic.work>');
		expect(await digests()).toEqual({ sent: 0, failed: 0, left: 0 });
		const t = token('confirm', sent[0]);
		// Reading the link, as a mail scanner would, confirms nothing.
		expect(await E.readEmailLink('confirm', t)).toMatchObject({ login: 'ana', done: false });
		expect(await digests()).toMatchObject({ sent: 0 });
		expect(await E.useEmailLink('confirm', t)).toBe(true);
		expect(await digests()).toMatchObject({ sent: 1 });
	});

	it('refuses a link that is forged, old, of the other kind, or for an address since changed', async () => {
		await E.setEmail(user('ana'), 'ana@x.test', O);
		const t = token('confirm', sent[0]);
		expect(await E.readEmailLink('confirm', `${t}x`)).toBeNull();
		expect(await E.readEmailLink('confirm', t.replace(`.${ids.ana}.`, `.${ids.bo}.`))).toBeNull();
		expect(await E.readEmailLink('confirm', t, Date.now() + 4 * 86_400_000)).toBeNull();
		expect(await E.useEmailLink('unsubscribe', t)).toBe(false);
		await sql!`update user_email set confirm_sent_at = now() - interval '2 minutes'`;
		await E.setEmail(user('ana'), 'other@x.test', O);
		expect(await E.useEmailLink('confirm', t)).toBe(false);
	});

	it('sends each person only the projects they can open', async () => {
		for (const l of ['ana', 'bo', 'cy', 'di']) await confirmed(l);
		expect(await digests()).toEqual({ sent: 2, failed: 0, left: 0 });
		const to = (l: string) => sent.find((m) => m.To === `${l}@x.test`)?.TextBody;
		expect(to('ana')).toContain('/p/secret');
		expect(to('bo')).toContain('/p/web');
		expect(to('bo')).not.toContain('secret');
		expect(to('bo')).not.toContain(`project ${ids.secret}`);
	});

	it('sends nothing to a disabled person, or about a team that isn’t active', async () => {
		await confirmed('ana');
		await confirmed('bo');
		await sql!`update app_user set disabled_at = now() where id = ${ids.bo}`;
		expect(await digests()).toMatchObject({ sent: 1, failed: 0 });
		expect(sent[0].To).toBe('ana@x.test');
		await sql!`update user_email set digest_sent_on = null`;
		await sql!`update tenant set status = 'suspended'`;
		expect(await digests()).toMatchObject({ sent: 0, failed: 0 });
	});

	it('sends once a day, even when two runs meet', async () => {
		await confirmed('ana');
		await Promise.all([digests(), digests()]);
		await digests();
		expect(sent).toHaveLength(1);
	});

	it('stops from the link in the email, and starts again from Settings', async () => {
		await confirmed('ana');
		await digests();
		const t = token('unsubscribe', sent[0]);
		expect(sent[0].Headers).toEqual([
			{ Name: 'List-Unsubscribe', Value: `<${O}/email/unsubscribe/${t}>` }
		]);
		expect(await E.useEmailLink('unsubscribe', t)).toBe(true);
		await sql!`update user_email set digest_sent_on = null`;
		expect(await digests()).toMatchObject({ sent: 0 });
		await E.setEmailDigest(ids.ana, true);
		expect(await digests()).toMatchObject({ sent: 1 });
	});

	it('stops for an address Postmark refuses, and goes on to the next person', async () => {
		await confirmed('ana');
		await confirmed('bo');
		answer = (m) => (m.To === 'ana@x.test' ? refuse(422, 406) : ok());
		expect(await digests()).toEqual({ sent: 1, failed: 1, left: 0 });
		expect(await E.emailSetting(ids.ana)).toMatchObject({
			confirmed: false,
			problem: E.REFUSED_ADDRESS
		});
	});

	it('gives up when Postmark itself refuses us, and tries everyone again next time', async () => {
		await sql!`insert into membership (user_id, project_id, role) values (${ids.cy}, ${ids.web}, 'viewer')`;
		await sql!`insert into tenant_member (tenant_id, user_id, role) values (${ids.tenant}, ${ids.di}, 'admin')`;
		for (const l of ['ana', 'bo', 'cy', 'di']) await confirmed(l);
		answer = () => refuse(401, 10);
		expect(await digests()).toEqual({ sent: 0, failed: 3, left: 1 });
		const [j] = await sql!`select error from job_run where kind = 'email' order by id desc limit 1`;
		expect(j.error).toContain('Postmark said 401 (10)');
		answer = ok;
		expect(await digests()).toEqual({ sent: 4, failed: 0, left: 0 });
		await sql!`delete from membership where user_id = ${ids.cy}`;
		await sql!`delete from tenant_member where user_id = ${ids.di}`;
	});

	it('doesn’t blame the addresses when the sender may be what is wrong', async () => {
		await confirmed('ana');
		answer = () => refuse(422, 300);
		expect(await digests()).toMatchObject({ failed: 1 });
		expect(await E.emailSetting(ids.ana)).toMatchObject({ confirmed: true, problem: null });
	});

	it('keeps an address confirmed when it is given again', async () => {
		await confirmed('ana');
		expect(await E.setEmail(user('ana'), 'Ana@X.test', O)).toMatchObject({ ok: true });
		expect(await E.setEmail(user('ana'), 'a@b.co, c@d.co', O)).toMatchObject({ ok: false });
		expect(sent).toHaveLength(0);
		expect(await E.emailSetting(ids.ana)).toMatchObject({ confirmed: true });
	});

	it('limits confirmations, and removing the address doesn’t reset that', async () => {
		const later = () => sql!`update user_email set confirm_sent_at = now() - interval '2 minutes'`;
		expect(await E.setEmail(user('ana'), 'a0@x.test', O)).toMatchObject({ ok: true });
		expect(await E.setEmail(user('ana'), 'a1@x.test', O)).toMatchObject({ ok: false });
		for (let n = 1; n < 5; n++) {
			await later();
			await E.removeEmail(ids.ana);
			expect(await E.setEmail(user('ana'), `a${n}@x.test`, O)).toMatchObject({ ok: true });
		}
		await later();
		expect(await E.setEmail(user('ana'), 'a5@x.test', O)).toMatchObject({ ok: false });
		expect(sent).toHaveLength(5);
		expect((await E.emailSetting(ids.ana))?.email).toBe('a4@x.test');
	});

	it('leaves out a project that can’t be read, and sends the rest', async () => {
		for (const l of ['ana', 'bo']) await confirmed(l);
		await sql!`delete from job_run`;
		unreadable = ids.secret;
		try {
			expect(await digests()).toEqual({ sent: 2, failed: 0, left: 0 });
		} finally {
			unreadable = '';
		}
		const ana = sent.find((m) => m.To === 'ana@x.test')!.TextBody;
		expect(ana).toContain('/p/web');
		expect(ana).not.toContain('/p/secret');
		expect(await sql!`select error from job_run where kind = 'email'`).toEqual([
			{ error: 'bad cache' }
		]);
	});

	describe('what needs the person themselves', () => {
		const text = (l: string) => sent.find((m) => m.To === `${l}@x.test`)?.TextBody ?? '';
		beforeEach(async () => {
			await sql!`update app_user set refresh_token_enc = 'x', refresh_token_expires_at = now() + interval '1 day'`;
		});
		afterEach(async () => {
			await sql!`update project set last_error = null, failing_since = null, fail_count = 0`;
			await sql!`delete from pending_edit`;
			await sql!`delete from invitation`;
		});

		it('tells only a team’s admins that a project has stopped syncing, once it has lasted', async () => {
			await confirmed('ana');
			await confirmed('bo');
			const fail = (
				since: string
			) => sql!`update project set last_error = 'GitHub 500', fail_count = 3,
				failing_since = now() - ${since}::interval where id = ${ids.web}`;
			await fail('1 hour');
			await digests();
			expect(text('ana')).not.toContain('syncing');
			sent = [];
			await sql!`update user_email set digest_sent_on = null`;
			await fail('7 hours');
			await digests();
			expect(text('ana')).toContain('Acme: acme/web isn’t syncing');
			expect(text('ana')).toContain(`${O}/p/web`);
			expect(text('bo')).not.toContain('syncing');
		});

		it('tells the author, and nobody else, that their edits are held', async () => {
			await confirmed('ana');
			await confirmed('bo');
			const op = sql!.json({ type: 'remove' });
			for (const project of [ids.web, ids.secret])
				await sql!`insert into pending_edit (project_id, user_id, item_id, op)
					values (${project}, ${ids.bo}, 'W1', ${op})`;
			await digests();
			expect(text('bo')).not.toContain('Sign in again');
			sent = [];
			await sql!`update user_email set digest_sent_on = null`;
			await sql!`update app_user set refresh_token_expires_at = now() - interval '1 day' where id = ${ids.bo}`;
			await digests();
			// The edit in a project Bo can no longer open isn't named.
			expect(text('bo')).toContain('Sign in again to save your edit in web');
			expect(text('bo')).toContain(`${O}/auth/github?next=%2Fp%2Fweb`);
			expect(text('ana')).not.toMatch(/Sign in again|held/);
		});

		it('sends the rest when what needs the person can’t be read', async () => {
			await confirmed('ana');
			await sql!`alter table invitation rename to invitation_gone`;
			try {
				expect(await digests()).toMatchObject({ sent: 1, failed: 0 });
			} finally {
				await sql!`alter table invitation_gone rename to invitation`;
			}
			expect(text('ana')).toContain('/p/web');
		});

		it('mentions an invitation once, to someone in no team, who has nothing else', async () => {
			await confirmed('di');
			expect(await digests()).toMatchObject({ sent: 0 });
			await sql!`update user_email set digest_sent_on = current_date - 1`;
			await sql!`insert into invitation (tenant_id, github_id, github_login, role, token_hash, invited_by, expires_at)
				values (${ids.tenant}, 4, 'di', 'member', 'tok', ${ids.ana}, now() + interval '14 days')`;
			expect(await digests()).toMatchObject({ sent: 1 });
			expect(text('di')).toContain('You are invited to join Acme');
			expect(text('di')).not.toContain('/p/');
			sent = [];
			await sql!`update user_email set digest_sent_on = current_date - 1`;
			await sql!`update invitation set created_at = now() - interval '2 days'`;
			expect(await digests()).toMatchObject({ sent: 0 });
		});
	});

	it('asks for an address once, whatever the answer', async () => {
		expect(await E.emailPrompt(ids.ana)).toEqual({ kind: 'ask' });
		await E.emailDeclined(ids.ana);
		expect(await E.emailPrompt(ids.ana)).toBeNull();
		// Declining later than giving one leaves it alone.
		await E.setEmail(user('bo'), 'bo@x.test', O);
		await E.emailDeclined(ids.bo);
		expect(await E.emailPrompt(ids.bo)).toEqual({ kind: 'confirm', email: 'bo@x.test' });
		await E.useEmailLink('confirm', token('confirm', sent[0]));
		expect(await E.emailPrompt(ids.bo)).toBeNull();
		await E.refusedAddress(ids.bo, 'bo@x.test');
		expect(await E.emailPrompt(ids.bo)).toEqual({ kind: 'refused', email: 'bo@x.test' });
		await E.removeEmail(ids.bo);
		expect(await E.emailPrompt(ids.bo)).toBeNull();
	});

	it('can still be given after saying no', async () => {
		await E.emailDeclined(ids.ana);
		expect(await E.setEmail(user('ana'), 'ana@x.test', O)).toMatchObject({ ok: true });
		expect(await E.useEmailLink('confirm', token('confirm', sent[0]))).toBe(true);
	});

	it('doesn’t ask before migration 020', async () => {
		await sql!`alter table user_email rename column asked_at to gone`;
		try {
			expect(await E.emailPrompt(ids.ana)).toBeNull();
			await E.emailDeclined(ids.ana);
		} finally {
			await sql!`alter table user_email rename column gone to asked_at`;
		}
	});

	it('goes with the account', async () => {
		const [u] = await sql!`insert into app_user (github_id, github_login)
			values (50, 'ed') returning id`;
		await E.setEmail({ id: String(u.id), githubLogin: 'ed' }, 'ed@x.test', O);
		await sql!`delete from app_user where id = ${u.id}`;
		expect(await sql!`select 1 from user_email where user_id = ${u.id}`).toHaveLength(0);
	});

	it('is absent before migration 019', async () => {
		await sql!`alter table user_email rename to user_email_gone`;
		try {
			expect(await E.emailSetting(ids.ana)).toBeNull();
			expect(await digests()).toEqual({ sent: 0, failed: 0, left: 0 });
		} finally {
			await sql!`alter table user_email_gone rename to user_email`;
		}
	});
});
