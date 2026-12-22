-- The Insights API (PM96) and the features' counts it gives (PM97); docs/data-design-2.md §3 and §4.

-- An agent's name to the service, made by a platform admin.
create table service_account (
	service_account_id uuid primary key default uuidv7(),
	name text not null,
	permissions text[] not null default '{insights.read}' check (permissions <@ array['insights.read']),
	created_by_account_id uuid not null references account on delete restrict,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now(),
	deleted_at timestamptz
);
create unique index service_account_name on service_account (lower(name)) where deleted_at is null;
create trigger service_account_updated_at before update on service_account
	for each row execute function set_updated_at();

create table service_account_token (
	service_account_token_id uuid primary key default uuidv7(),
	service_account_id uuid not null references service_account on delete restrict,
	-- SHA-256 of the token, which is shown once and kept nowhere.
	token_hash text not null,
	expires_at timestamptz not null,
	last_used_on date,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now(),
	deleted_at timestamptz,
	constraint service_account_token_90_days check (expires_at <= created_at + interval '90 days')
);
create unique index service_account_token_hash on service_account_token (token_hash) where deleted_at is null;
create index service_account_token_account on service_account_token (service_account_id) where deleted_at is null;
create trigger service_account_token_updated_at before update on service_account_token
	for each row execute function set_updated_at();

-- Every call, written before it is answered. A record.
create table insights_request (
	insights_request_id uuid primary key default uuidv7(),
	service_account_id uuid not null references service_account on delete restrict,
	endpoint text not null,
	parameters_json jsonb not null default '{}',
	status integer not null,
	row_count integer not null default 0,
	created_at timestamptz not null default now()
);
create index insights_request_recent on insights_request (service_account_id, created_at desc);

-- How often a feature was used on a day. It holds no person, team or project.
create table feature_event_day (
	feature_event_day_id uuid primary key default uuidv7(),
	event text not null,
	day date not null default current_date,
	outcome text not null,
	count integer not null default 1,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now(),
	unique (event, day, outcome)
);
create trigger feature_event_day_updated_at before update on feature_event_day
	for each row execute function set_updated_at();

-- Each build, from the first request it answered.
create table deploy (
	deploy_id uuid primary key default uuidv7(),
	version text not null unique,
	built_at timestamptz,
	first_seen_at timestamptz not null default now(),
	created_at timestamptz not null default now()
);

insert into projectmagic_log.log_exclusion (table_name, column_name, reason) values
	('service_account_token', 'token_hash', 'secret'),
	('service_account_token', 'last_used_on', 'bookkeeping');
insert into projectmagic_log.log_exemption (table_name, reason) values
	('insights_request', 'a record: append-only'),
	('feature_event_day', 'a daily count'),
	('deploy', 'a record of a build');
select projectmagic_log.shadow(t) from unnest(array['service_account', 'service_account_token']) t;

revoke execute on all functions in schema projectmagic_log from public;
