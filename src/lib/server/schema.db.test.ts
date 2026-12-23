// The standard's data rules, checked against the schema the migrations make (PM91, PM89;
// docs/data-design.md §2 to §5). Skipped unless TEST_DATABASE_URL is set (see test-database.ts).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { freshSchema, testSql } from './test-database.ts';

const sql = testSql('schema');

/** Records: what happened, never logically deleted (§3). */
const RECORDS = [
	'audit_entry',
	'edit_attempt',
	'edit_commit',
	'error_occurrence',
	'job_run',
	'cron_run',
	'operations_alert',
	'webhook_delivery',
	'feedback',
	'inference_usage',
	'erasure_ledger',
	'sign_in_link',
	'setup_state',
	'communication_log',
	'insights_request',
	'access_token_request',
	'feature_event_day',
	'deploy'
];
/** `platform_setting` is read no more once `setting` is there; a later migration drops it (PM94). */
const UNDESIGNED = ['platform_setting', 'schema_migration'];

describe.skipIf(!sql)('the schema (standards.md §3, Data)', () => {
	let tables: { schema: string; name: string; columns: string[] }[];

	beforeAll(async () => {
		await freshSchema('schema', sql!);
		const rows = await sql!<{ schema: string; name: string; column: string }[]>`
			select c.table_schema as schema, c.table_name as name, c.column_name as column
			from information_schema.columns c
			join information_schema.tables t using (table_schema, table_name)
			where c.table_schema in ('public', 'cache') and t.table_type = 'BASE TABLE'
			order by c.ordinal_position`;
		const by = new Map<string, { schema: string; name: string; columns: string[] }>();
		for (const r of rows) {
			const k = `${r.schema}.${r.name}`;
			if (!by.has(k)) by.set(k, { schema: r.schema, name: r.name, columns: [] });
			by.get(k)!.columns.push(r.column);
		}
		tables = [...by.values()];
	});
	afterAll(() => sql?.end());

	const entities = () =>
		tables.filter(
			(t) => t.schema === 'public' && !RECORDS.includes(t.name) && !UNDESIGNED.includes(t.name)
		);

	it('gives every table created_at', () => {
		expect(tables.filter((t) => !t.columns.includes('created_at')).map((t) => t.name)).toEqual([
			'schema_migration'
		]);
	});

	it('gives every entity and extension updated_at and deleted_at', () => {
		const missing = entities().filter(
			(t) => !t.columns.includes('updated_at') || !t.columns.includes('deleted_at')
		);
		expect(missing.map((t) => t.name)).toEqual([]);
	});

	it('keys every entity by a uuid named after its table, defaulting to uuidv7()', async () => {
		const keyed = await sql!<{ name: string; column: string; type: string; fallback: string }[]>`
			select tc.table_name as name, k.column_name as column, c.data_type as type,
				coalesce(c.column_default, '') as fallback
			from information_schema.table_constraints tc
			join information_schema.key_column_usage k using (constraint_schema, constraint_name)
			join information_schema.columns c
				on c.table_schema = k.table_schema and c.table_name = k.table_name and c.column_name = k.column_name
			where tc.constraint_type = 'PRIMARY KEY' and tc.table_schema = 'public'`;
		const extensions = [
			'tenant_setting',
			'account_email',
			'billing_customer',
			'slack_installation'
		];
		for (const t of entities().filter((t) => !extensions.includes(t.name))) {
			const key = keyed.filter((k) => k.name === t.name);
			expect(key, t.name).toEqual([
				{ name: t.name, column: `${t.name}_id`, type: 'uuid', fallback: 'uuidv7()' }
			]);
		}
	});

	it('sets updated_at by trigger on every table that has it', async () => {
		const triggered = new Set(
			(
				await sql!<{ name: string }[]>`
				select event_object_table as name from information_schema.triggers
				where trigger_name like '%\_updated\_at' and action_timing = 'BEFORE'`
			).map((r) => r.name)
		);
		const untriggered = tables.filter(
			(t) => t.columns.includes('updated_at') && !triggered.has(t.name)
		);
		expect(untriggered.map((t) => t.name)).toEqual([]);
	});

	it('never cascades a delete through a foreign key', async () => {
		const cascading = await sql!<{ name: string }[]>`
			select conname as name from pg_constraint
			where contype = 'f' and confdeltype in ('c', 'n', 'd')`;
		expect(cascading.map((r) => r.name)).toEqual([]);
	});

	it('keeps a unique key on a logically deleted table unique among undeleted rows only', async () => {
		// Primary keys are exempt: they are the row itself, or, on an extension, its entity's key.
		const indexes = await sql!<{ table: string; index: string; def: string }[]>`
			select i.tablename as table, i.indexname as index, i.indexdef as def
			from pg_indexes i
			join pg_index x on x.indexrelid = (quote_ident(i.schemaname) || '.' || quote_ident(i.indexname))::regclass
			where i.schemaname = 'public' and x.indisunique and not x.indisprimary`;
		const deletable = new Set(entities().map((t) => t.name));
		const plain = indexes.filter(
			(i) =>
				deletable.has(i.table) &&
				!/WHERE \(deleted_at IS NULL\)/.test(i.def) &&
				// fingerprint is a natural key that error_occurrence refers to; groups are resolved, not deleted
				i.index !== 'error_group_fingerprint_key' &&
				i.index !== 'invitation_token_hash_key'
		);
		expect(plain.map((i) => i.index)).toEqual([]);
	});

	it('keeps caches in their own schema, with created_at and no deleted_at', () => {
		const caches = tables.filter((t) => t.schema === 'cache');
		expect(caches.map((t) => t.name).sort()).toEqual([
			'blob_parse',
			'blob_text',
			'branch',
			'branch_file',
			'delivery_event',
			'done_item',
			'github_rate_budget',
			'history_cursor',
			'item_inference',
			'stub_subscription',
			'task_finished'
		]);
		for (const t of caches) expect(t.columns, t.name).not.toContain('deleted_at');
	});

	it('names tables in full words', () => {
		const abbreviated = /(^|_)(app|ref|pref|doc|ops|msg|usr|cfg|tmp|info)(_|$)/;
		expect(tables.filter((t) => abbreviated.test(t.name)).map((t) => t.name)).toEqual([]);
	});
});
