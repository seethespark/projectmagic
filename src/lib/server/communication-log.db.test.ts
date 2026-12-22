// The record of what was sent (PM99), against a real Postgres. Skipped unless TEST_DATABASE_URL names
// a database this test may wipe, as in ops.db.test.ts.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { freshSchema, testSql } from './test-database.ts';

const sql = testSql('communication_log');
vi.mock('./db.ts', () => ({ db: () => sql }));
vi.mock('@vercel/functions', () => ({ waitUntil: () => {} }));

describe.skipIf(!sql)('communication log', () => {
	let L: typeof import('./communication-log.ts');
	let account: string;
	let tenant: string;

	const rows = () =>
		sql!<
			{
				kind: string;
				category: string;
				recipient: string | null;
				subject: string | null;
				body: string | null;
				outcome: string;
				error: string | null;
			}[]
		>`select kind, category, recipient, subject, body, outcome, error from communication_log
			order by communication_log_id`;
	const send = () => Promise.resolve();

	beforeAll(async () => {
		await freshSchema('communication_log', sql!);
		L = await import('./communication-log.ts');
	});
	afterAll(() => sql?.end());
	beforeEach(async () => {
		await sql!`truncate communication_log, invitation, account_email, slack_link, tenant, account cascade`;
		[{ account_id: account }] = await sql!<{ account_id: string }[]>`
			insert into account (login_email, name) values ('dee@example.com', 'Dee') returning account_id`;
		[{ tenant_id: tenant }] = await sql!<{ tenant_id: string }[]>`
			insert into tenant (slug, name) values ('acme', 'Acme') returning tenant_id`;
	});

	it('writes the row before sending, and closes it after', async () => {
		let during: string | undefined;
		await L.logged({ kind: 'sign_in', channel: 'email', accountId: account }, async () => {
			during = (await rows())[0].outcome;
		});
		expect(during).toBe('sending');
		expect((await rows())[0].outcome).toBe('sent');
	});

	it('keeps a body only for an alert', async () => {
		await L.logged({ kind: 'sign_in', channel: 'email', body: 'https://pm.test/secret' }, send);
		await L.logged({ kind: 'alert', channel: 'slack', body: 'The sync failed' }, send);
		expect((await rows()).map((r) => [r.body, r.category])).toEqual([
			[null, 'operational'],
			['The sync failed', 'internal']
		]);
	});

	it('records how it did not go, without the address in the error, and throws on', async () => {
		const m = { kind: 'sign_in', channel: 'email', accountId: account } as const;
		for (const e of [
			new L.NotSent('refused', 'no such address dee@example.com'),
			new L.NotSent('not set up', 'no token'),
			new Error('timeout')
		])
			await expect(L.logged(m, () => Promise.reject(e))).rejects.toBe(e);
		const r = await rows();
		expect(r.map((x) => x.outcome)).toEqual(['refused', 'not set up', 'failed']);
		expect(r[0].error).not.toContain('dee@example.com');
	});

	it('sends even when the record cannot be written', async () => {
		let went = false;
		await L.logged(
			{ kind: 'sign_in', channel: 'email', accountId: '00000000-0000-7000-8000-000000000000' },
			async () => {
				went = true;
			}
		);
		expect(went).toBe(true);
	});

	const invite = async () => {
		const [i] = await sql!<{ id: string }[]>`
			insert into invitation (tenant_id, email, by_email, role, token_hash, invited_by_account_id, expires_at)
			values (${tenant}, 'new@example.com', true, 'member', gen_random_uuid()::text, ${account},
				now() + interval '14 days') returning invitation_id as id`;
		await L.logged(
			{ kind: 'invitation', channel: 'email', invitationId: i.id, recipient: 'new@example.com' },
			send
		);
		return i.id;
	};

	it.each([
		['accepted', 'accepted_at = now()'],
		['withdrawn', 'revoked_at = now(), email = null'],
		['deleted with its team', 'deleted_at = now()']
	])('forgets an invited address once the invitation is %s', async (_, set) => {
		const id = await invite();
		await sql!`update invitation set ${sql!.unsafe(set)} where invitation_id = ${id}`;
		expect((await rows())[0]).toMatchObject({ recipient: null, outcome: 'sent' });
	});

	it('forgets an invited address when the daily tidy finds it lapsed', async () => {
		const id = await invite();
		await sql!`update invitation set expires_at = now() - interval '1 day' where invitation_id = ${id}`;
		await sql!`select projectmagic_log.clear_lapsed_invitations()`;
		expect((await rows())[0].recipient).toBeNull();
	});

	it('forgets an email address when the person removes it', async () => {
		await sql!`insert into account_email (account_id, email) values (${account}, 'Dee@example.com')`;
		await L.logged(
			{
				kind: 'daily_email',
				channel: 'email',
				accountId: account,
				recipient: 'dee@example.com',
				subject: '1 item'
			},
			send
		);
		await sql!`update account_email set confirms = confirms + 1`;
		expect((await rows())[0].recipient).toBe('dee@example.com');
		await sql!`update account_email set email = null`;
		expect((await rows())[0]).toMatchObject({ recipient: null, subject: null });
	});

	it('forgets a Slack user when the person unlinks', async () => {
		await sql!`insert into slack_link (account_id, slack_team_id, slack_user_id) values (${account}, 'T1', 'U1')`;
		await L.logged(
			{ kind: 'slack_reply', channel: 'slack', recipient: 'U1', accountId: account },
			send
		);
		await sql!`update slack_link set deleted_at = now()`;
		expect((await rows())[0].recipient).toBeNull();
	});

	it('keeps no address or Slack user for someone with no account', async () => {
		// Nothing could ever clear it: they can't remove or unlink what they don't have.
		await L.logged({ kind: 'slack_reply', channel: 'slack', recipient: 'U1' }, send);
		expect((await rows())[0]).toMatchObject({ recipient: null, outcome: 'sent' });
	});

	it('is cleared when its person is erased, with any row whose words name them', async () => {
		await L.logged(
			{ kind: 'sign_in', channel: 'email', accountId: account, recipient: 'dee@example.com' },
			send
		);
		await L.logged(
			{ kind: 'alert', channel: 'slack', body: 'Sync failed for dee@example.com' },
			send
		);
		await L.logged({ kind: 'alert', channel: 'slack', body: 'The sync failed' }, send);
		await sql!`update account set deleted_at = now() where account_id = ${account}`;
		const [l] = await sql!<{ erasure_ledger_id: string }[]>`
			insert into erasure_ledger (account_id) values (${account}) returning erasure_ledger_id`;
		await sql!`select projectmagic_log.erase_account(${l.erasure_ledger_id})`;
		expect((await rows()).map((r) => [r.recipient, r.body])).toEqual([
			[null, null],
			[null, null],
			[null, 'The sync failed']
		]);
	});

	it('removes rows past their keeping: 90 days for an alert, 400 for the rest', async () => {
		for (const [kind, category, days] of [
			['alert', 'internal', 91],
			['alert', 'internal', 89],
			['sign_in', 'operational', 399],
			['sign_in', 'operational', 401]
		] as const)
			await sql!`insert into communication_log (kind, category, channel, created_at)
				values (${kind}, ${category}, 'email', now() - make_interval(days => ${days}))`;
		expect(await L.purgeCommunicationLog()).toBe(2);
		expect((await rows()).map((r) => r.kind).sort()).toEqual(['alert', 'sign_in']);
	});

	it('lists the latest for the platform, with the team', async () => {
		await L.logged(
			{ kind: 'team_digest', channel: 'slack', tenantId: tenant, subject: '2 waiting' },
			send
		);
		expect(await L.recentCommunications()).toMatchObject([
			{ kind: 'team_digest', team: 'Acme', outcome: 'sent', recipient: null }
		]);
	});
});
