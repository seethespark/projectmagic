// The shadow logs, the actor and erasure (PM90; docs/data-design.md §6, §7), against a real Postgres.
// Skipped unless TEST_DATABASE_URL is set (see test-database.ts).
import { globSync, readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { formatId } from '#lib/core/ids.ts';
import { freshSchema, testSql } from './test-database.ts';
import { LOGGED } from './changes.ts';

const sql = testSql('shadow_logs', 4);
vi.mock('./db.ts', () => ({ db: () => sql }));
vi.mock('$app/env/private', () => ({ VERCEL_ENV: undefined }));

/** Writes to a logged table that go round `change` and `write`, and so would name nobody. */
function unattributed(): string[] {
	const names = Object.keys(LOGGED).join('|');
	const raw = new RegExp(
		`\\bdb\\(\\)[^\`;]*\`\\s*(?:with [^\`]*?)?(?:insert into|update|delete from) (?:${names})\\b(?! ?_)|\\bdb\\(\\)\\.begin`,
		'g'
	);
	return globSync('src/**/*.ts')
		.filter((f) => !/\.(test|e2e)\.ts$|paraglide/.test(f))
		.filter((f) => !/server\/(actor|ops|seed|test-database)\.ts$/.test(f))
		.flatMap((f) => [...readFileSync(f, 'utf8').matchAll(raw)].map((m) => `${f}: ${m[0]}`));
}

it('every change to an entity goes through the actor’s helper', () => {
	expect(unattributed()).toEqual([]);
});

describe.skipIf(!sql)('shadow logs', () => {
	let A: typeof import('./actor.ts');
	let ana: string;
	let bo: string;
	let team: string;
	const logs = (table: string, where = sql!`true`) =>
		sql!`select * from ${sql!(`projectmagic_log.${table}_log`)} where ${where} order by log_id`;
	const person = async (login: string, n: number, email: string | null = null) => {
		const [a] =
			await sql!`insert into account (github_id, github_login, name, login_email, refresh_token_enc)
			values (${n}, ${login}, ${login}, ${email}, 'sealed') returning account_id as id`;
		return a.id as string;
	};

	beforeAll(async () => {
		await freshSchema('shadow_logs', sql!);
		A = await import('./actor.ts');
		ana = await person('ana', 1);
		bo = await person('bo-smith', 2, 'bo@example.com');
		const [t] =
			await sql!`insert into tenant (slug, name) values ('acme', 'Acme') returning tenant_id as id`;
		team = t.id;
		await sql!`insert into tenant_membership (tenant_id, account_id, role) values (${team}, ${ana}, 'admin')`;
	});
	afterAll(async () => {
		await sql?.end();
	});

	it('cover every table, or say why not, and every column', async () => {
		const tables = (
			await sql!<{ t: string }[]>`select table_name as t from information_schema.tables
				where table_schema = 'public' and table_type = 'BASE TABLE'`
		).map((r) => r.t);
		const exempt = (
			await sql!<{ t: string }[]>`select table_name as t from projectmagic_log.log_exemption`
		).map((r) => r.t);
		expect(tables.filter((t) => !exempt.includes(t)).sort()).toEqual(Object.keys(LOGGED).sort());
		expect(exempt.filter((t) => !tables.includes(t))).toEqual([]);
		const loose = await sql!`
			select b.table_name, b.column_name from information_schema.columns b
			where b.table_schema = 'public' and b.table_name in ${sql!(Object.keys(LOGGED))}
			and not exists (select 1 from information_schema.columns l where l.table_schema = 'projectmagic_log'
				and l.table_name = b.table_name || '_log' and l.column_name = b.column_name)
			and not exists (select 1 from projectmagic_log.log_exclusion x
				where x.table_name = b.table_name and x.column_name = b.column_name)`;
		expect(loose).toHaveLength(0);
		// An exclusion of a column that has gone would hide the next one of that name.
		const stale = await sql!`select 1 from projectmagic_log.log_exclusion x where not exists (
			select 1 from information_schema.columns b where b.table_schema = 'public'
			and b.table_name = x.table_name and b.column_name = x.column_name)`;
		expect(stale).toHaveLength(0);
	});

	it('hold no secret, by name', async () => {
		const secrets = await sql!`select table_name, column_name from information_schema.columns
			where table_schema = 'projectmagic_log' and (column_name like '%\\_enc' or column_name like '%\\_hash')`;
		expect(secrets).toHaveLength(0);
	});

	it('keep no copy of what the privacy policy says goes when it is removed', async () => {
		const kept = await sql!`select table_name, column_name from information_schema.columns
			where table_schema = 'projectmagic_log' and (column_name = 'email' or column_name = 'slack_user_id')`;
		expect(kept).toHaveLength(0);
	});

	it('are written only by functions nobody else may call, which trust no search path', async () => {
		const open =
			await sql!`select proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
			where n.nspname = 'projectmagic_log' and (has_function_privilege('public', p.oid, 'execute')
				or not coalesce(p.proconfig::text like '%search_path=%', false))`;
		expect(open).toHaveLength(0);
	});

	it('record the person a change is made as, one row for each row changed', async () => {
		await A.actAs(
			ana,
			() => A.write`update account set ai_opt_out = true where account_id in ${sql!([ana, bo])}`
		);
		const rows = await logs('account', sql!`op = 'U'`);
		expect(rows.map((r) => [r.account_id, r.modified_by, r.ai_opt_out])).toEqual(
			expect.arrayContaining([
				[ana, ana, true],
				[bo, ana, true]
			])
		);
		expect(rows).toHaveLength(2);
		expect(rows[0].txid).toBe(rows[1].txid);
	});

	it('record nobody for the service’s own work, even straight after a person’s on the same connection', async () => {
		for (let i = 0; i < 6; i++) {
			await A.actAs(
				ana,
				() => A.write`update tenant set name = ${`Ana ${i}`} where tenant_id = ${team}`
			);
			await A.write`update tenant set name = ${`Nobody ${i}`} where tenant_id = ${team}`;
		}
		for (const r of await logs('tenant', sql!`op = 'U'`))
			expect(r.modified_by).toBe(r.name.startsWith('Ana') ? ana : null);
	});

	it('take the person once the request has said who it is, and keep requests apart', async () => {
		const request = (who: string, name: string) =>
			A.actAs(null, async () => {
				await sql!`select 1`;
				A.setActor(who);
				await A.change(async (tx) => {
					await tx`select pg_sleep(0.02)`;
					await tx`update account set name = ${name} where account_id = ${who}`;
				});
			});
		await Promise.all([request(ana, 'Ana A'), request(bo, 'Bo B')]);
		const rows = await logs('account', sql!`name in ('Ana A', 'Bo B')`);
		expect(rows.map((r) => r.modified_by === r.account_id)).toEqual([true, true]);
	});

	it('leave out what changes nothing, or only bookkeeping', async () => {
		const before = (await logs('tenant_membership')).length;
		await sql!`update tenant_membership set last_seen_at = now()`;
		await sql!`update tenant_membership set role = role`;
		expect(await logs('tenant_membership')).toHaveLength(before);
	});

	it('log an upsert as what it did, and nothing from a change that was undone', async () => {
		await sql!`insert into tenant_setting (tenant_id) values (${team})`;
		await sql!`insert into tenant_setting (tenant_id, ai_enabled) values (${team}, false)
			on conflict (tenant_id) do update set ai_enabled = excluded.ai_enabled`;
		await A.change(async (tx) => {
			await tx`update tenant_setting set email_members = true where tenant_id = ${team}`;
			throw new Error('no');
		}).catch(() => {});
		expect(
			(await logs('tenant_setting')).map((r) => [r.op, r.ai_enabled, r.email_members])
		).toEqual([
			['I', true, false],
			['U', false, false]
		]);
	});

	it('refuse a write once a column is neither logged nor excluded, until the table is shadowed again', async () => {
		await sql!`alter table tier add column colour text`;
		await expect(sql!`update tier set colour = 'red'`).rejects.toThrow(
			/neither logged nor excluded: colour/
		);
		await sql!`select projectmagic_log.shadow('tier')`;
		await sql!`update tier set colour = 'red'`;
		expect((await logs('tier')).at(-1)).toMatchObject({ op: 'U', colour: 'red' });
	});

	describe('the Audit page', () => {
		let changes: typeof import('./changes.ts').changes;
		beforeAll(async () => {
			({ changes } = await import('./changes.ts'));
			await A.actAs(
				ana,
				() =>
					A.write`update tenant set name = 'Zephyr', status_reason = 'why' where tenant_id = ${team}`
			);
		});

		it('says who changed which columns, and never what they held', async () => {
			const r = await changes({ table: 'tenant' });
			expect(r!.rows[0]).toMatchObject({
				table: 'tenant',
				row: formatId('tenant', team),
				op: 'U',
				actor: 'ana',
				columns: ['name', 'status_reason']
			});
			expect(JSON.stringify(await changes({}))).not.toMatch(/Zephyr|Nobody|bo@example/);
		});
		it('filters by row, person and day, and finds nothing for a filter that names nothing', async () => {
			const id = formatId('tenant', team);
			expect((await changes({ row: id }))!.rows.every((r) => r.row === id)).toBe(true);
			expect((await changes({ row: team }))!.rows.length).toBeGreaterThan(0);
			expect((await changes({ actor: '@Ana' }))!.rows.every((r) => r.actor === 'ana')).toBe(true);
			expect((await changes({ to: '2020-01-01' }))!.rows).toEqual([]);
			for (const f of [{ row: 'nope' }, { actor: 'nobody-here' }, { table: 'pg_authid' }])
				expect((await changes(f))!.rows).toEqual([]);
		});
		it('pages without missing or repeating a row', async () => {
			const all = (await changes({}, 1000))!.rows.map((r) => r.id);
			const seen: string[] = [];
			let before: string | undefined;
			do {
				const page = (await changes({ before }, 7))!;
				seen.push(...page.rows.map((r) => r.id));
				before = page.next ?? undefined;
			} while (before);
			expect(seen).toEqual(all);
		});
	});

	describe('erasure', () => {
		const everywhere = async (text: string) => {
			const tables = await sql!<{ s: string; t: string }[]>`
				select table_schema as s, table_name as t from information_schema.tables
				where table_schema in ('public', 'projectmagic_log') and table_type = 'BASE TABLE'`;
			const hits: string[] = [];
			for (const { s, t } of tables) {
				const [{ n }] = await sql!`select count(*)::int as n from ${sql!(`${s}.${t}`)} x
					where x::text ilike ${`%${text}%`}`;
				if (n) hits.push(t);
			}
			return hits;
		};

		it('is refused for an account that isn’t deleted', async () => {
			const [l] =
				await sql!`insert into erasure_ledger (account_id) values (${ana}) returning erasure_ledger_id as id`;
			await expect(sql!`select projectmagic_log.erase_account(${l.id})`).rejects.toThrow(
				/not deleted/
			);
			await sql!`delete from erasure_ledger`;
		});

		it('clears a deleted person from the tables and the logs, marks each row, and leaves others alone', async () => {
			const E = await import('./erasure.ts');
			await sql!`insert into account_email (account_id, email) values (${bo}, 'bo@work.example')`;
			await sql!`insert into slack_link (account_id, slack_team_id, slack_user_id) values (${bo}, 'T1', 'UBOBO')`;
			await sql!`insert into feedback (account_id, comment) values (${bo}, 'I am Bo'), (${ana}, 'I am Ana')`;
			await sql!`insert into error_group (fingerprint, source, message) values
				('f1', 'server', 'no user bo-smith'), ('f2', 'server', 'no user bo-smithson')`;
			await sql!`insert into error_occurrence (ref, fingerprint, source, message, account_id)
				values ('r1', 'f1', 'server', 'no user bo-smith', ${bo})`;
			await sql!`insert into audit_entry (action, target, data_json) values
				('member.invited', 'user:x', '{"login": "Bo-Smith"}'), ('member.invited', 'user:y', '{"login": "ana"}')`;
			await sql!`insert into invitation (tenant_id, github_id, github_login, token_hash, expires_at, accepted_at) values
				(${team}, 2, 'bo-smith', 'h1', now() + interval '1 day', now()),
				(${team}, 7, 'cy', 'h2', now() + interval '1 day', null)`;
			const [inst] =
				await sql!`insert into installation (github_installation_id, tenant_id, github_account_login)
				values (5, ${team}, 'acme') returning installation_id as id`;
			const [p] =
				await sql!`insert into project (github_repo_id, owner, repo, installation_id, tenant_id)
				values (6, 'acme', 'web', ${inst.id}, ${team}) returning project_id as id`;
			await sql!`insert into job_run (kind, outcome, error) values
				('email', 'failed', 'GitHub refused bo-smith'), ('sync', 'failed', 'timed out')`;
			await sql!`insert into edit_attempt (project_id, account_id, item_id, op, error) values
				(${p.id}, ${bo}, 'A1', 'edit', 'refused'), (${p.id}, ${ana}, 'A2', 'edit', 'timed out')`;
			await sql!`insert into operations_alert (key, title, detail) values ('k', 'Trouble', 'for bo@example.com')`;
			await sql!`insert into webhook_delivery (delivery_id, event, detail) values ('d1', 'push', 'by bo-smith')`;
			await sql!`insert into cron_run (steps_json) values (${sql!.json([
				{ step: 'sync', ok: true, counts: { ran: 2 } },
				{ step: 'email digest', ok: false, error: 'bo@example.com bounced' }
			])})`;
			// Still open, in another team's name: left alone until it closes.
			await sql!`insert into invitation (tenant_id, github_id, github_login, token_hash, expires_at)
				values (${team}, 2, 'bo-smith', 'h3', now() + interval '1 day')`;
			await A.actAs(bo, () =>
				A.change(async (tx) => {
					await tx`update slack_link set deleted_at = now() where account_id = ${bo}`;
					await tx`update account_email set deleted_at = now() where account_id = ${bo}`;
					await tx`update account set deleted_at = now(), name = 'Deleted person', github_id = null,
						github_login = null, login_email = null where account_id = ${bo}`;
					await E.askErasure(tx, bo, bo);
				})
			);
			expect(await everywhere('bo@example.com')).toContain('account_log');

			expect(await E.eraseDue()).toEqual({ erased: 1, failed: 0 });
			for (const text of ['bo@example.com', 'bo@work.example', 'UBOBO', 'I am Bo'])
				expect(await everywhere(text), text).toEqual([]);
			// The one left is somebody else's name that starts the same.
			expect((await everywhere('bo-smith')).sort()).toEqual([
				'error_group',
				'error_group_log',
				'invitation',
				'invitation_log'
			]);
			expect(await everywhere('I am Ana')).toEqual(['feedback']);
			expect(
				(await sql!`select github_login from invitation order by github_id`).map(
					(r) => r.github_login
				)
			).toEqual([null, 'bo-smith', 'cy']);
			// Nothing else that recorded an error names them, and what doesn't is as it was.
			expect((await sql!`select error from job_run order by kind`).map((r) => r.error)).toEqual([
				'[erased]',
				'timed out'
			]);
			expect(
				(await sql!`select error from edit_attempt order by item_id`).map((r) => r.error)
			).toEqual(['[erased]', 'timed out']);
			expect((await sql!`select steps_json from cron_run`)[0].steps_json).toEqual([
				{ step: 'sync', ok: true, counts: { ran: 2 } },
				{ step: 'email digest', ok: false, error: '[erased]' }
			]);
			for (const t of ['account', 'account_email', 'slack_link'])
				expect(await logs(t, sql!`op = 'X' and account_id = ${bo}`), t).toHaveLength(1);
			for (const t of ['invitation', 'error_group'])
				expect(await logs(t, sql!`op = 'X'`), t).toHaveLength(1);
			const [ledger] = await sql!`select * from erasure_ledger`;
			expect(ledger).toMatchObject({ account_id: bo, requested_by_account_id: bo });
			expect(ledger.completed_at).toBeInstanceOf(Date);
			expect(ledger.scrubbed_json).toMatchObject({
				account: 1,
				slack_link: 1,
				feedback: 1,
				audit_entry: 1
			});
			expect(await E.eraseDue()).toEqual({ erased: 0, failed: 0 });

			// The invitation left open closes, and the next day's run takes the name from it.
			await sql!`update invitation set expires_at = now() - interval '1 minute' where token_hash = 'h3'`;
			await E.eraseDue();
			expect((await everywhere('bo-smith')).sort()).toEqual(['error_group', 'error_group_log']);
			expect((await sql!`select github_login from invitation where token_hash = 'h2'`)[0]).toEqual({
				github_login: 'cy'
			});
		});

		it('is asked for, by the migration, for accounts deleted before it', async () => {
			let gone = '';
			await freshSchema('shadow_logs', sql!, {
				'002_shadow_logs.sql': async () => {
					const [a] =
						await sql!`insert into account (name, deleted_at) values ('Deleted person', now())
						returning account_id as id`;
					gone = a.id;
					await sql!`insert into account (github_id, github_login) values (9, 'zoe')`;
					await sql!`insert into feedback (account_id, comment) values (${gone}, 'Call me on 01234')`;
				}
			});
			const E = await import('./erasure.ts');
			expect(await sql!`select account_id from erasure_ledger`).toEqual([{ account_id: gone }]);
			expect(await E.eraseDue()).toEqual({ erased: 1, failed: 0 });
			expect(await everywhere('01234')).toEqual([]);
		});
	});
});
