-- The MCP server's tokens (PM41; specs/mcp.md §4, approved 2026-12-23).

-- A person's token for an agent, reading one team. Shown once; only its hash is kept.
create table access_token (
	access_token_id uuid primary key default uuidv7(),
	account_id uuid not null references account on delete restrict,
	tenant_id uuid not null references tenant on delete restrict,
	-- The person's label. Null once the token is revoked or the person erased.
	name text check (char_length(name) between 1 and 60),
	token_hash text not null,
	expires_at timestamptz not null,
	last_used_on date,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now(),
	deleted_at timestamptz,
	constraint access_token_90_days check (expires_at <= created_at + interval '90 days')
);
create unique index access_token_hash on access_token (token_hash) where deleted_at is null;
create index access_token_owner on access_token (account_id, tenant_id) where deleted_at is null;
create index access_token_team on access_token (tenant_id) where deleted_at is null;
create trigger access_token_updated_at before update on access_token
	for each row execute function set_updated_at();

-- Every answered request, written before it is answered. A record, holding nothing from a repository.
create table access_token_request (
	access_token_request_id uuid primary key default uuidv7(),
	access_token_id uuid not null references access_token on delete restrict,
	method text not null,
	tool text,
	status integer not null,
	row_count integer not null default 0,
	created_at timestamptz not null default now()
);
create index access_token_request_recent on access_token_request (access_token_id, created_at desc);
create index access_token_request_age on access_token_request (created_at);

-- When the person's roles were last read from GitHub successfully: a token trusts them no longer than a day.
alter table tenant_membership add column github_roles_read_at timestamptz;

insert into projectmagic_log.log_exclusion (table_name, column_name, reason) values
	('access_token', 'token_hash', 'secret'),
	('access_token', 'last_used_on', 'bookkeeping'),
	('tenant_membership', 'github_roles_read_at', 'bookkeeping');
insert into projectmagic_log.log_exemption (table_name, reason) values
	('access_token_request', 'a record: append-only');
select projectmagic_log.shadow(t) from unnest(array['access_token', 'tenant_membership']) t;

-- Only selected plans have it, so it starts off: a flag with no minimum tier would give it to all of them.
insert into feature_flag (key, label, enabled) values ('mcp', 'Agent access (MCP)', false);

create or replace function projectmagic_log.erase_account(ledger uuid) returns jsonb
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

	-- Their agent tokens (PM41): the label they typed goes, from the rows and the log.
	update public.access_token set name = null, deleted_at = coalesce(deleted_at, pg_catalog.now())
		where account_id = who;
	get diagnostics n = row_count;
	update projectmagic_log.access_token_log set name = null where account_id = who;
	insert into projectmagic_log.access_token_log (access_token_id, account_id, op)
		select access_token_id, account_id, 'X' from public.access_token where account_id = who;
	done := done || pg_catalog.jsonb_build_object('access_token', n);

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

	-- What was sent to them (PM99): the account's rows, any sent to an address it had, and any whose words
	-- name them, as an alert can.
	update public.communication_log set recipient = null, subject = null, body = null, error = null
		where account_id = who
			or pg_catalog.lower(recipient) = any(select pg_catalog.lower(p) from pg_catalog.unnest(people) p)
			or projectmagic_log.names_any(recipient, people) or projectmagic_log.names_any(subject, people)
			or projectmagic_log.names_any(body, people) or projectmagic_log.names_any(error, people);
	get diagnostics n = row_count;
	done := done || pg_catalog.jsonb_build_object('communication_log', n);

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

revoke execute on all functions in schema projectmagic_log from public;
