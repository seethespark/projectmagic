import { createHash, generateKeyPairSync, randomBytes } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { freshSchema, testSql } from './test-database.ts';

const sql = testSql('settings', 4);
const env: Record<string, string | undefined> = {};
vi.mock('$app/env/private', () => ({
	get DATABASE_URL() {
		return env.DATABASE_URL;
	},
	get TOKEN_ENCRYPTION_KEY() {
		return env.TOKEN_ENCRYPTION_KEY;
	},
	get VERCEL_ENV() {
		return env.VERCEL_ENV;
	},
	get SLACK_CLIENT_ID() {
		return env.SLACK_CLIENT_ID;
	},
	get SLACK_CLIENT_SECRET() {
		return env.SLACK_CLIENT_SECRET;
	}
}));
// `down` stands for a database that doesn't answer.
let down = false;
vi.mock('./db.ts', () => ({
	db: () => {
		if (down) throw Object.assign(new Error('no connection'), { code: 'ECONNREFUSED' });
		return sql;
	}
}));

const settings = await import('./settings.ts');

describe.skipIf(!sql)('the settings (PM94)', () => {
	let admin: string;
	const rows = () => sql!`select name, value_encrypted from setting order by name`;

	beforeAll(async () => {
		env.TOKEN_ENCRYPTION_KEY = randomBytes(32).toString('base64');
		await freshSchema('settings', sql!);
		[{ admin }] = await sql!<{ admin: string }[]>`
			insert into account (name, login_email) values ('Ada', 'ada@example.com')
			returning account_id as admin`;
		await sql!`insert into platform_setting (key, value_json) values ('signup', '"closed"')`;
	});
	afterAll(() => sql?.end());
	beforeEach(() => {
		settings.forgetSettings();
		down = false;
		env.VERCEL_ENV = undefined;
		env.SLACK_CLIENT_ID = 'id-from-env';
		env.SLACK_CLIENT_SECRET = 'secret-from-env';
	});

	it('makes no rows on a preview, and reads the environment', async () => {
		env.VERCEL_ENV = 'preview';
		await settings.loadSettings();
		expect(await rows()).toHaveLength(0);
		expect(settings.text('slack.client_id')).toBe('id-from-env');
		expect(settings.isOn('slack.on')).toBe(true);
	});

	it('copies each first value from the environment, encrypted, and the old rows', async () => {
		await settings.loadSettings();
		const made = await rows();
		expect(made.length).toBeGreaterThan(20);
		expect(JSON.stringify(made)).not.toContain('from-env');
		expect(settings.text('slack.client_secret')).toBe('secret-from-env');
		expect(await settings.stored('signup')).toBe('closed');
	});

	it('never copies a value into a row that exists', async () => {
		expect((await settings.changeSetting('slack.client_id', null, admin)).ok).toBe(true);
		settings.forgetSettings();
		await settings.loadSettings();
		expect(settings.text('slack.client_id')).toBeNull();
	});

	it('refuses to turn a feature on until it has what it needs', async () => {
		await settings.changeSetting('slack.on', 'off', admin);
		expect(await settings.changeSetting('slack.on', 'on', admin)).toEqual({
			ok: false,
			problem: { code: 'setting.incomplete', params: { missing: 'Slack client ID' } }
		});
		await settings.changeSetting('slack.client_id', 'abc', admin);
		expect((await settings.changeSetting('slack.on', 'on', admin)).ok).toBe(true);
		expect(settings.isOn('slack.on')).toBe(true);
	});

	it('never clears what sign-in needs, and checks what is typed', async () => {
		expect(await settings.changeSetting('session.secret', null, admin)).toMatchObject({
			problem: { code: 'setting.required' }
		});
		expect(await settings.changeSetting('inference.provider', 'other', admin)).toMatchObject({
			problem: { code: 'setting.invalid' }
		});
		expect(await settings.changeSetting('signup', 'open', admin)).toMatchObject({
			problem: { code: 'setting.unknown' }
		});
	});

	it('never gives a page a secret', async () => {
		const secret = (await settings.settingRows()).find((r) => r.name === 'slack.client_secret');
		expect(secret).toMatchObject({ set: true, value: null, hint: { ending: '-env' } });
		expect(JSON.stringify(await settings.settingRows())).not.toContain('secret-from-env');
	});

	it('hints at which secret is stored, never at a short one, and at a key by its fingerprint', async () => {
		const row = async (name: string) =>
			(await settings.settingRows()).find((r) => r.name === name)!.hint;
		await settings.changeSetting('email.postmark_token', 'short-one', admin);
		expect(await row('email.postmark_token')).toBeNull();
		await settings.changeSetting('email.postmark_token', 'a-longer-token-wxyz', admin);
		expect(await row('email.postmark_token')).toEqual({ ending: 'wxyz' });
		const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
		await settings.changeSetting(
			'github.private_key',
			privateKey.export({ type: 'pkcs1', format: 'pem' }).toString(),
			admin
		);
		const der = publicKey.export({ type: 'spki', format: 'der' });
		expect(await row('github.private_key')).toEqual({
			fingerprint: `SHA256:${createHash('sha256').update(der).digest('base64')}`
		});
	});

	it('logs every change, with who and without the value', async () => {
		const count = async () =>
			(
				await sql!`select 1 from projectmagic_log.setting_log l join setting s using (setting_id)
					where s.name = 'email.from'`
			).length;
		await settings.loadSettings();
		const before = await count();
		await settings.changeSetting('email.from', 'one@example.com', admin);
		await settings.changeSetting('email.from', 'two@example.com', admin);
		expect(await count()).toBe(before + 2);
		const columns = await sql!`select column_name from information_schema.columns
			where table_schema = 'projectmagic_log' and table_name = 'setting_log'`;
		expect(columns.map((c) => c.column_name)).not.toContain('value_encrypted');
		const audit = await sql!`select data_json from audit_entry where target = 'setting:email.from'`;
		expect(JSON.stringify(audit)).not.toContain('example.com');
	});

	it('refreshes after three minutes, and keeps the last good values if that fails', async () => {
		await settings.loadSettings(0);
		await sql!`update setting set value_encrypted = 'not.a.value' where name = 'email.from'`;
		await settings.loadSettings(60_000);
		expect(settings.text('email.from')).toBe('two@example.com');
		await settings.loadSettings(200_000);
		expect(settings.text('email.from')).toBe('two@example.com');
	});

	it('reads the environment until the table is there', async () => {
		await sql!`alter table setting rename to setting_away`;
		try {
			await settings.loadSettings();
			expect(settings.text('slack.client_id')).toBe('id-from-env');
			expect(await settings.stored('signup')).toBeUndefined();
			expect(await settings.putSetting('signup', 'open', admin)).toBe(false);
		} finally {
			await sql!`alter table setting_away rename to setting`;
		}
	});

	it('has no settings at all, not the environment’s, when the first read fails, and soon recovers', async () => {
		await settings.loadSettings();
		await settings.changeSetting('slack.client_id', 'from-the-table', admin);
		settings.forgetSettings();
		down = true;
		expect(await settings.loadSettings(0)).toBe(false);
		expect(settings.text('slack.client_id')).toBeNull();
		expect(settings.text('slack.client_secret')).toBeNull();
		down = false;
		// Not at once, so that a fault isn't a query for every request.
		expect(await settings.loadSettings(1_000)).toBe(false);
		expect(await settings.loadSettings(6_000)).toBe(true);
		expect(settings.text('slack.client_id')).toBe('from-the-table');
	});

	it('reads every other setting when one can’t be read, and says which', async () => {
		await settings.loadSettings();
		await settings.changeSetting('email.from', 'good@example.com', admin);
		await sql!`update setting set value_encrypted = 'not.a.value' where name = 'email.from'`;
		settings.forgetSettings();
		expect(await settings.loadSettings()).toBe(true);
		expect(settings.text('email.from')).toBeNull();
		expect(settings.text('slack.client_id')).toBe('from-the-table');
		const [run] = await sql!<{ error: string }[]>`
			select error from job_run where kind = 'setting value' order by started_at desc limit 1`;
		expect(run.error).toContain('email.from');
		await settings.changeSetting('email.from', 'two@example.com', admin);
	});

	it('gives nothing, not an error, for a value cut short', async () => {
		await settings.loadSettings();
		const [was] = await sql!<{ value_encrypted: string }[]>`
			select value_encrypted from setting where name = 'signup'`;
		for (const broken of ['not.a.value', '']) {
			await sql!`update setting set value_encrypted = ${broken} where name = 'signup'`;
			settings.forgetSettings();
			await expect(settings.stored('signup')).resolves.toBeNull();
		}
		await sql!`update setting set value_encrypted = ${was.value_encrypted} where name = 'signup'`;
	});

	it('changes nothing on a preview', async () => {
		await settings.loadSettings();
		env.VERCEL_ENV = 'preview';
		expect(await settings.changeSetting('email.from', 'preview@example.com', admin)).toMatchObject({
			problem: { code: 'setting.preview' }
		});
		await expect(settings.putSetting('signup', 'open', admin)).rejects.toThrow();
		expect(await settings.stored('signup')).toBe('closed');
	});
});
