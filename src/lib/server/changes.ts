// The Audit page's changes (PM90, features.md *Admin area*): the shadow logs by table, row, actor and
// time. Only metadata leaves the database: which columns changed, never what they held.
import type { PendingQuery, Row } from 'postgres';
import { formatId, isUuid, parseId, type IdKind } from '#lib/core/ids.ts';
import { db } from './db.ts';
import { missingSchema } from './ops.ts';

/** Each logged table's key, and the kind of id it is where one is registered. */
export const LOGGED: Record<string, { key: string; kind?: IdKind }> = {
	access_token: { key: 'access_token_id' },
	account: { key: 'account_id', kind: 'account' },
	account_email: { key: 'account_id', kind: 'account' },
	billing_customer: { key: 'tenant_id', kind: 'tenant' },
	billing_price: { key: 'billing_price_id' },
	checkout: { key: 'checkout_id', kind: 'checkout' },
	error_group: { key: 'error_group_id', kind: 'errorGroup' },
	feature_flag: { key: 'feature_flag_id' },
	installation: { key: 'installation_id', kind: 'installation' },
	invitation: { key: 'invitation_id', kind: 'invitation' },
	pending_edit: { key: 'pending_edit_id' },
	project: { key: 'project_id', kind: 'project' },
	project_membership: { key: 'project_membership_id' },
	slack_installation: { key: 'tenant_id', kind: 'tenant' },
	slack_link: { key: 'slack_link_id' },
	subscription: { key: 'subscription_id' },
	support_session: { key: 'support_session_id' },
	tenant: { key: 'tenant_id', kind: 'tenant' },
	tenant_flag_override: { key: 'tenant_flag_override_id' },
	tenant_membership: { key: 'tenant_membership_id' },
	tenant_quota_override: { key: 'tenant_quota_override_id' },
	tenant_setting: { key: 'tenant_id', kind: 'tenant' },
	tier: { key: 'tier_id', kind: 'tier' },
	tier_quota: { key: 'tier_quota_id' },
	setting: { key: 'setting_id' },
	service_account: { key: 'service_account_id' },
	service_account_token: { key: 'service_account_token_id' }
};
const KINDS = [...new Set(Object.values(LOGGED).flatMap((t) => t.kind ?? []))];

export interface ChangeFilter {
	table?: string;
	/** A row's id, as shown here or as a uuid. */
	row?: string;
	/** A GitHub login, a name, or an account's id. */
	actor?: string;
	/** Days, both included, as `2026-12-22`. */
	from?: string;
	to?: string;
	/** The last row of the page before. */
	before?: string;
}

export interface Change {
	id: string;
	at: string;
	table: string;
	row: string;
	op: 'I' | 'U' | 'D' | 'X';
	/** The person, or null for the service. */
	actor: string | null;
	/** What an update changed, by column name. */
	columns: string[];
}

/** Any id shown here, as its uuid. */
const anyId = (text: string): string | null =>
	isUuid(text) ? text : (KINDS.map((k) => parseId(k, text)).find((id) => id) ?? null);

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const day = (text: string | undefined) =>
	text && DAY.test(text) && !Number.isNaN(Date.parse(text)) ? text : null;

const NOT_DATA = ['log_id', 'op', 'txid', 'logged_at', 'modified_by', 'created_at', 'updated_at'];

/** Newest first; null before migration 002. A filter that names nothing finds nothing. */
export async function changes(
	f: ChangeFilter,
	limit = 100
): Promise<{ rows: Change[]; next: string | null } | null> {
	const sql = db();
	const none = { rows: [], next: null };
	const asked = f.table ? [f.table].filter((t) => Object.hasOwn(LOGGED, t)) : Object.keys(LOGGED);
	// A migration runs after its deploy, so a table's log may not be there yet.
	const tables = (
		await sql<{ t: string }[]>`select t from unnest(${asked}::text[]) t
			where to_regclass('projectmagic_log.' || t || '_log') is not null`
	).map((r) => r.t);
	const row = f.row ? anyId(f.row.trim()) : null;
	if (!tables.length || (f.row && !row)) return none;
	let actors: string[] | null = null;
	if (f.actor) {
		const who = f.actor.trim().replace(/^@/, '');
		const id = anyId(who);
		actors = (
			await sql<{ id: string }[]>`select account_id as id from account
				where ${id ? sql`account_id = ${id}` : sql`lower(github_login) = lower(${who}) or lower(name) = lower(${who})`}`
		).map((r) => r.id);
		if (!actors.length) return none;
	}
	const [from, to] = [day(f.from), day(f.to)];
	const before = isUuid(f.before) ? f.before : null;

	const one = (table: string): PendingQuery<Row[]> => {
		const log = sql(`projectmagic_log.${table}_log`);
		const key = sql(LOGGED[table].key);
		// The page is cut first, so that only its rows are compared with the ones before them.
		return sql`(select l.log_id, ${table}::text as table_name, l.${key} as row_id, l.op, l.logged_at, l.modified_by,
				case when l.op = 'U' then (
					select array_agg(e.key order by e.key) from jsonb_each(to_jsonb(l)) e
					where e.key <> all(${NOT_DATA}::text[]) and e.value is distinct from (
						select to_jsonb(p) from ${log} p
						where p.${key} = l.${key} and p.log_id < l.log_id and p.op <> 'X'
						order by p.log_id desc limit 1) -> e.key
				) end as columns
			from (select * from ${log} x where true
				${row ? sql`and x.${key} = ${row}` : sql``}
				${actors ? sql`and x.modified_by in ${sql(actors)}` : sql``}
				${from ? sql`and x.logged_at >= ${from}::date` : sql``}
				${to ? sql`and x.logged_at < ${to}::date + 1` : sql``}
				${before ? sql`and x.log_id < ${before}` : sql``}
				order by x.log_id desc limit ${limit + 1}) l)`;
	};
	let found: {
		log_id: string;
		table_name: string;
		row_id: string;
		op: Change['op'];
		logged_at: Date;
		actor: string | null;
		columns: string[] | null;
	}[];
	try {
		found = await sql`
			select c.log_id, c.table_name, c.row_id, c.op, c.logged_at, c.columns,
				coalesce(a.github_login, a.name, c.modified_by::text) as actor
			from (${tables.map(one).reduce((all, next) => sql`${all} union all ${next}`)}) c
			left join account a on a.account_id = c.modified_by
			order by c.log_id desc limit ${limit + 1}`;
	} catch (e) {
		if (missingSchema(e)) return null;
		throw e;
	}
	const rows = found.slice(0, limit).map((r) => {
		const kind = LOGGED[r.table_name].kind;
		return {
			id: r.log_id,
			at: r.logged_at.toISOString(),
			table: r.table_name,
			row: kind ? formatId(kind, r.row_id) : r.row_id,
			op: r.op,
			actor: r.actor,
			columns: r.columns ?? []
		};
	});
	return { rows, next: found.length > limit ? rows.at(-1)!.id : null };
}
