-- Shadow logs and erasure (PM90 phase 1; docs/data-design.md §6 and §7, and the standards repository's
-- patterns/data-api.md §2, §3 and §6). Every entity and extension table gets `<table>_log`, written by
-- statement triggers with the actor, the operation and the row. Nothing the app does can skip it.

create schema projectmagic_log;

-- What isn't logged, and why. A column that is neither in the log nor here fails the write.
create table projectmagic_log.log_exclusion (
	table_name text not null,
	column_name text not null,
	reason text not null,
	created_at timestamptz not null default now(),
	primary key (table_name, column_name)
);
-- Tables with no log, and why.
create table projectmagic_log.log_exemption (
	table_name text primary key,
	reason text not null,
	created_at timestamptz not null default now()
);

insert into projectmagic_log.log_exclusion (table_name, column_name, reason) values
	('account', 'refresh_token_enc', 'secret'),
	('invitation', 'token_hash', 'secret'),
	('tenant_setting', 'slack_webhook_enc', 'secret'),
	('slack_installation', 'bot_token_enc', 'secret'),
	-- The privacy policy says these go when the person removes them, so no copy is made.
	('account_email', 'email', 'personal: goes when removed'),
	('invitation', 'email', 'personal: goes when removed'),
	('slack_link', 'slack_user_id', 'personal: goes when removed'),
	('pending_edit', 'op', 'a team''s content'),
	('pending_edit', 'base', 'a team''s content'),
	('pending_edit', 'conflict', 'a team''s content'),
	('project', 'config_json', 'a team''s content'),
	-- Written by the service as it works, on every sync, page or message. They say nothing of who changed
	-- what, and would bury what does.
	('account', 'refresh_token_expires_at', 'bookkeeping'),
	('account', 'refresh_error', 'bookkeeping'),
	('account', 'refresh_error_at', 'bookkeeping'),
	('installation', 'token_error', 'bookkeeping'),
	('installation', 'token_error_at', 'bookkeeping'),
	('project', 'last_sync_at', 'bookkeeping'),
	('project', 'last_error', 'bookkeeping'),
	('project', 'sync_started_at', 'bookkeeping'),
	('project', 'sync_again', 'bookkeeping'),
	('project', 'last_webhook_at', 'bookkeeping'),
	('project', 'failing_since', 'bookkeeping'),
	('project', 'fail_count', 'bookkeeping'),
	('project', 'edit_state', 'bookkeeping'),
	('project', 'edit_detail', 'bookkeeping'),
	('project', 'edit_pr', 'bookkeeping'),
	('project', 'accept_claimed_at', 'bookkeeping'),
	('project', 'approving_pr', 'bookkeeping'),
	('project', 'approving_at', 'bookkeeping'),
	('tenant_membership', 'github_synced_at', 'bookkeeping'),
	('tenant_membership', 'last_seen_at', 'bookkeeping'),
	('project_membership', 'synced_at', 'bookkeeping'),
	('slack_link', 'digest_sent_on', 'bookkeeping'),
	('tenant_setting', 'digest_sent_on', 'bookkeeping'),
	('tenant_setting', 'digest_last_error', 'bookkeeping'),
	('tenant_setting', 'digest_failed_at', 'bookkeeping'),
	('account_email', 'digest_sent_on', 'bookkeeping'),
	('slack_installation', 'last_error', 'bookkeeping'),
	('slack_installation', 'failed_at', 'bookkeeping'),
	('error_group', 'last_seen', 'bookkeeping'),
	('error_group', 'occurrences', 'bookkeeping'),
	('pending_edit', 'claimed_at', 'bookkeeping');

insert into projectmagic_log.log_exemption (table_name, reason) values
	('audit_entry', 'a record: append-only'),
	('edit_attempt', 'a record: append-only'),
	('edit_commit', 'a record: append-only'),
	('error_occurrence', 'a record: append-only'),
	('job_run', 'a record of a run'),
	('cron_run', 'a record of a run'),
	('operations_alert', 'a record of an alert'),
	('webhook_delivery', 'a record of a delivery'),
	('feedback', 'a record: append-only'),
	('inference_usage', 'a daily count'),
	('erasure_ledger', 'a record: append-only'),
	('sign_in_link', 'a one-time token'),
	('setup_state', 'a one-time token'),
	('platform_setting', 'holds secrets until PM94 designs settings'),
	('schema_migration', 'the migrations'' own');

-- The trigger: one insert per statement. An update that changes nothing but excluded columns and
-- updated_at writes no row. Its arguments are the table's key.
create function projectmagic_log.write_log() returns trigger
	language plpgsql security definer set search_path = '' as $$
declare
	log_table text := pg_catalog.format('projectmagic_log.%I', tg_table_name || '_log');
	actor uuid := nullif(pg_catalog.current_setting('app.modified_by', true), '')::uuid;
	unlogged text;
	cols text;
	new_cols text;
	new_compared text;
	old_compared text;
	same_key text;
begin
	select
		pg_catalog.string_agg(b.attname, ', ') filter (where l.attname is null and x.column_name is null),
		pg_catalog.string_agg(pg_catalog.format('%I', b.attname), ', ' order by b.attnum)
			filter (where l.attname is not null and x.column_name is null),
		pg_catalog.string_agg(pg_catalog.format('n.%I', b.attname), ', ' order by b.attnum)
			filter (where l.attname is not null and x.column_name is null),
		pg_catalog.string_agg(pg_catalog.format('n.%I', b.attname), ', ' order by b.attnum)
			filter (where l.attname is not null and x.column_name is null and b.attname <> 'updated_at'),
		pg_catalog.string_agg(pg_catalog.format('o.%I', b.attname), ', ' order by b.attnum)
			filter (where l.attname is not null and x.column_name is null and b.attname <> 'updated_at')
	into unlogged, cols, new_cols, new_compared, old_compared
	from pg_catalog.pg_attribute b
	left join pg_catalog.pg_attribute l on l.attrelid = log_table::pg_catalog.regclass
		and l.attname = b.attname and not l.attisdropped
	left join projectmagic_log.log_exclusion x on x.table_name = tg_table_name and x.column_name = b.attname
	where b.attrelid = tg_relid and b.attnum > 0 and not b.attisdropped;
	if unlogged is not null then
		raise exception '% has columns neither logged nor excluded: %. Call shadow() in the migration that adds them.',
			tg_table_name, unlogged;
	end if;

	if tg_op = 'INSERT' then
		execute pg_catalog.format('insert into %s (%s, op, modified_by) select %s, ''I'', $1 from new_rows n',
			log_table, cols, new_cols) using actor;
	elsif tg_op = 'DELETE' then
		execute pg_catalog.format('insert into %s (%s, op, modified_by) select %s, ''D'', $1 from old_rows n',
			log_table, cols, new_cols) using actor;
	else
		select pg_catalog.string_agg(pg_catalog.format('o.%1$I = n.%1$I', k), ' and ')
			into same_key from pg_catalog.unnest(tg_argv) k;
		execute pg_catalog.format(
			'insert into %s (%s, op, modified_by) select %s, ''U'', $1 from new_rows n
				left join old_rows o on %s where row(%s) is distinct from row(%s)',
			log_table, cols, new_cols, same_key, new_compared, old_compared) using actor;
	end if;
	return null;
end $$;

-- Gives a table its log, or its log the columns added since. The rows already there are logged once, as
-- they are, so that their next change has something to be compared with.
create function projectmagic_log.shadow(base text) returns void
	language plpgsql set search_path = '' as $$
declare
	relation regclass := pg_catalog.format('public.%I', base)::regclass;
	log_table text := pg_catalog.format('projectmagic_log.%I', base || '_log');
	fresh boolean := pg_catalog.to_regclass(log_table) is null;
	key_columns text;
	key_arguments text;
	cols text;
	c record;
begin
	select pg_catalog.string_agg(pg_catalog.format('%I', a.attname), ', ' order by k.n),
			pg_catalog.string_agg(pg_catalog.quote_literal(a.attname), ', ' order by k.n)
		into key_columns, key_arguments
		from pg_catalog.pg_index i
		cross join lateral pg_catalog.unnest(i.indkey::int2[]) with ordinality k(attnum, n)
		join pg_catalog.pg_attribute a on a.attrelid = i.indrelid and a.attnum = k.attnum
		where i.indrelid = relation and i.indisprimary;
	if fresh then
		execute pg_catalog.format(
			'create table %s (
				log_id uuid not null default pg_catalog.uuidv7(),
				op text not null check (op in (''I'', ''U'', ''D'', ''X'')),
				txid xid8 not null default pg_catalog.pg_current_xact_id(),
				logged_at timestamptz not null default pg_catalog.clock_timestamp(),
				modified_by uuid)', log_table);
	end if;
	if exists (
		select 1 from pg_catalog.pg_attribute a where a.attrelid = relation and not a.attisdropped
			and a.attname in ('log_id', 'op', 'txid', 'logged_at', 'modified_by')
			and not exists (select 1 from projectmagic_log.log_exclusion x
				where x.table_name = base and x.column_name = a.attname))
	then
		raise exception '% has a column named as one of the log''s own: exclude it or rename it', base;
	end if;
	for c in
		select a.attname, pg_catalog.format_type(a.atttypid, a.atttypmod) as type
		from pg_catalog.pg_attribute a
		where a.attrelid = relation and a.attnum > 0 and not a.attisdropped
			and not exists (select 1 from projectmagic_log.log_exclusion x
				where x.table_name = base and x.column_name = a.attname)
		order by a.attnum
	loop
		execute pg_catalog.format('alter table %s add column if not exists %I %s', log_table, c.attname, c.type);
		cols := pg_catalog.concat_ws(', ', cols, pg_catalog.quote_ident(c.attname));
	end loop;
	if not fresh then return; end if;

	execute pg_catalog.format('create index on %s (txid, log_id)', log_table);
	execute pg_catalog.format('create index on %s (log_id)', log_table);
	execute pg_catalog.format('create index on %s (%s, log_id)', log_table, key_columns);
	execute pg_catalog.format('insert into %s (%s, op) select %s, ''I'' from %s', log_table, cols, cols, relation);
	execute pg_catalog.format('create trigger %I after insert on %s referencing new table as new_rows
		for each statement execute function projectmagic_log.write_log(%s)', base || '_log_insert', relation, key_arguments);
	execute pg_catalog.format('create trigger %I after update on %s referencing old table as old_rows new table as new_rows
		for each statement execute function projectmagic_log.write_log(%s)', base || '_log_update', relation, key_arguments);
	execute pg_catalog.format('create trigger %I after delete on %s referencing old table as old_rows
		for each statement execute function projectmagic_log.write_log(%s)', base || '_log_delete', relation, key_arguments);
end $$;

select projectmagic_log.shadow(t) from unnest(array[
	'tier', 'tenant', 'account', 'installation', 'project', 'tenant_membership', 'project_membership',
	'invitation', 'support_session', 'slack_link', 'tier_quota', 'feature_flag', 'tenant_flag_override',
	'tenant_quota_override', 'billing_price', 'subscription', 'checkout', 'error_group', 'pending_edit',
	'tenant_setting', 'account_email', 'billing_customer', 'slack_installation'
]) t;

-- Erasure ----------------------------------------------------------------------------------------

-- Who asked for an account to be erased, when, and when it was done. Kept always.
create table erasure_ledger (
	erasure_ledger_id uuid primary key default uuidv7(),
	account_id uuid not null references account on delete restrict,
	requested_by_account_id uuid references account on delete restrict,
	completed_at timestamptz,
	-- Rows scrubbed, by table.
	scrubbed_json jsonb,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now()
);
create index erasure_ledger_waiting on erasure_ledger (created_at) where completed_at is null;
create trigger erasure_ledger_updated_at before update on erasure_ledger
	for each row execute function set_updated_at();

-- Whether text names one of these people, as a whole word: a login of `al` isn't in `also`.
create function projectmagic_log.names_any(content text, names text[]) returns boolean
	language sql immutable set search_path = '' as $$
	select exists (
		select 1 from pg_catalog.unnest(names) n
		where content ~* ('(^|[^a-z0-9-])' || pg_catalog.regexp_replace(n, '([^a-zA-Z0-9])', '\\\1', 'g') || '($|[^a-z0-9-])'))
$$;

-- Scrubs a deleted account's personal data from the tables and their logs, and marks each row it
-- scrubbed with an X row, so that anything that copied the logs knows to do the same. The rows stay.
create function projectmagic_log.erase_account(ledger uuid) returns jsonb
	language plpgsql security definer set search_path = '' as $$
declare
	who uuid;
	people text[];
	github_ids bigint[];
	done jsonb := '{}';
	n bigint;
begin
	select l.account_id into who from public.erasure_ledger l
		join public.account a using (account_id)
		where l.erasure_ledger_id = ledger and l.completed_at is null and a.deleted_at is not null
		for update of l;
	if who is null then
		raise exception 'erasure % is done, or its account is not deleted', ledger;
	end if;

	-- Every login and sign-in address it had: the account itself was cleared when it was deleted.
	select pg_catalog.array_agg(distinct v) filter (where v <> ''),
			coalesce(pg_catalog.array_agg(distinct g) filter (where g is not null), '{}')
		into people, github_ids
		from (
			select github_login, github_id from projectmagic_log.account_log where account_id = who
			union all select login_email, null from projectmagic_log.account_log where account_id = who
			union all select email, null from public.account_email where account_id = who
		) x(v, g);
	people := coalesce(people, '{}');

	update public.account set name = 'Deleted person', github_id = null, github_login = null,
		login_email = null, refresh_token_enc = null where account_id = who;
	update projectmagic_log.account_log set name = 'Deleted person', github_id = null, github_login = null,
		login_email = null where account_id = who;
	insert into projectmagic_log.account_log (account_id, op) values (who, 'X');
	done := done || '{"account": 1}';

	update public.account_email set email = null, problem = null where account_id = who;
	get diagnostics n = row_count;
	update projectmagic_log.account_email_log set problem = null where account_id = who;
	insert into projectmagic_log.account_email_log (account_id, op)
		select account_id, 'X' from public.account_email where account_id = who;
	done := done || pg_catalog.jsonb_build_object('account_email', n);

	update public.slack_link set slack_user_id = 'erased' where account_id = who and deleted_at is not null;
	get diagnostics n = row_count;
	insert into projectmagic_log.slack_link_log (slack_link_id, account_id, op)
		select slack_link_id, account_id, 'X' from public.slack_link where account_id = who;
	done := done || pg_catalog.jsonb_build_object('slack_link', n);

	-- Invitations that are over. One still open is another team's, to a person who may yet accept it: once it is
	-- over without that, clear_lapsed_invitations() takes the name from it.
	with over as (
		update public.invitation set github_login = null, email = null,
			github_id = case when github_id is null then null else 0 end
		where (github_id = any(github_ids) or pg_catalog.lower(email) = any(select pg_catalog.lower(p) from pg_catalog.unnest(people) p))
			and (accepted_at is not null or revoked_at is not null or deleted_at is not null
				or expires_at < pg_catalog.now())
		returning invitation_id
	), logs as (
		update projectmagic_log.invitation_log l set github_login = null,
			github_id = case when github_id is null then null else 0 end
		from over where l.invitation_id = over.invitation_id
	), marks as (
		insert into projectmagic_log.invitation_log (invitation_id, op) select invitation_id, 'X' from over
	)
	select pg_catalog.count(*) into n from over;
	done := done || pg_catalog.jsonb_build_object('invitation', n);

	update public.feedback set comment = '[erased]' where account_id = who and comment <> '';
	get diagnostics n = row_count;
	done := done || pg_catalog.jsonb_build_object('feedback', n);

	update public.error_occurrence set message = '[erased]', stack = null
		where account_id = who or projectmagic_log.names_any(message, people)
			or projectmagic_log.names_any(stack, people);
	get diagnostics n = row_count;
	done := done || pg_catalog.jsonb_build_object('error_occurrence', n);
	with named as (
		update public.error_group set message = '[erased]'
		where projectmagic_log.names_any(message, people) returning error_group_id
	), logs as (
		update projectmagic_log.error_group_log l set message = '[erased]'
		from named where l.error_group_id = named.error_group_id
	), marks as (
		insert into projectmagic_log.error_group_log (error_group_id, op) select error_group_id, 'X' from named
	)
	select pg_catalog.count(*) into n from named;
	-- A group's words may have changed since.
	update projectmagic_log.error_group_log set message = '[erased]' where projectmagic_log.names_any(message, people);
	done := done || pg_catalog.jsonb_build_object('error_group', n);

	-- What else recorded an error or a note that names them. The rows, their counts and times stay.
	update public.job_run set error = case when error is null then null else '[erased]' end,
			detail_json = case when projectmagic_log.names_any(detail_json::text, people) then '{"erased": true}' else detail_json end
		where projectmagic_log.names_any(error, people) or projectmagic_log.names_any(detail_json::text, people);
	get diagnostics n = row_count;
	done := done || pg_catalog.jsonb_build_object('job_run', n);
	update public.edit_attempt set error = '[erased]'
		where error is not null and (account_id = who or projectmagic_log.names_any(error, people));
	get diagnostics n = row_count;
	done := done || pg_catalog.jsonb_build_object('edit_attempt', n);
	update public.operations_alert set title = 'Erased', detail = null
		where projectmagic_log.names_any(title, people) or projectmagic_log.names_any(detail, people);
	get diagnostics n = row_count;
	done := done || pg_catalog.jsonb_build_object('operations_alert', n);
	update public.webhook_delivery set detail = '[erased]' where projectmagic_log.names_any(detail, people);
	get diagnostics n = row_count;
	done := done || pg_catalog.jsonb_build_object('webhook_delivery', n);
	-- Only the step that names them: the others say how the run went.
	update public.cron_run set steps_json = (
			select coalesce(pg_catalog.jsonb_agg(case when projectmagic_log.names_any(s.step::text, people)
				then (s.step - 'error' - 'detail') || '{"error": "[erased]"}' else s.step end order by s.n), '[]')
			from pg_catalog.jsonb_array_elements(steps_json) with ordinality s(step, n))
		where projectmagic_log.names_any(steps_json::text, people);
	get diagnostics n = row_count;
	done := done || pg_catalog.jsonb_build_object('cron_run', n);

	update public.audit_entry set data_json = '{"erased": true}',
			target = case when projectmagic_log.names_any(target, people) then null else target end
		where projectmagic_log.names_any(data_json::text, people) or projectmagic_log.names_any(target, people);
	get diagnostics n = row_count;
	done := done || pg_catalog.jsonb_build_object('audit_entry', n);

	-- Edits already saved or discarded can hold a comment signed with the login.
	update public.pending_edit set op = '{}', base = null, conflict = null
		where account_id = who and deleted_at is not null;
	get diagnostics n = row_count;
	done := done || pg_catalog.jsonb_build_object('pending_edit', n);

	update public.erasure_ledger set completed_at = pg_catalog.now(), scrubbed_json = done
		where erasure_ledger_id = ledger;
	return done;
end $$;

-- Takes the person out of invitations that ended without being accepted, whoever they were for, in the table and
-- its log. Every day, so that a name an erasure had to leave in an open invitation goes when it closes.
create function projectmagic_log.clear_lapsed_invitations() returns bigint
	language plpgsql security definer set search_path = '' as $$
declare
	n bigint;
begin
	with lapsed as (
		update public.invitation set github_login = null, email = null,
			github_id = case when github_id is null then null else 0 end
		where accepted_at is null
			and (revoked_at is not null or deleted_at is not null or expires_at < pg_catalog.now())
			and (github_login is not null or email is not null or github_id <> 0)
		returning invitation_id
	), logs as (
		update projectmagic_log.invitation_log l set github_login = null,
			github_id = case when github_id is null then null else 0 end
		from lapsed where l.invitation_id = lapsed.invitation_id
	), marks as (
		insert into projectmagic_log.invitation_log (invitation_id, op) select invitation_id, 'X' from lapsed
	)
	select pg_catalog.count(*) into n from lapsed;
	return n;
end $$;

-- Accounts deleted before there was a ledger were cleared then, but not what they wrote.
insert into erasure_ledger (account_id) select account_id from account where deleted_at is not null;

revoke all on schema projectmagic_log from public;
revoke execute on all functions in schema projectmagic_log from public;
