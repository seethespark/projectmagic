-- The baseline (PM91, docs/data-design.md). Production was rebuilt empty, so this replaces the 23
-- migrations before it; from here on migrations are forward-only again.
--
-- Four kinds of table (§2): entities (UUIDv7 key named after the table, created_at, updated_at by
-- trigger, deleted_at, logical deletes), extensions (keyed by their entity), records (what
-- happened: never logically deleted, kept as retention says) and caches (copies of git, in the
-- `cache` schema, replaced by the sync). Needs Postgres 18 for uuidv7().

-- updated_at is set here, never by code.
create function set_updated_at() returns trigger language plpgsql as $$
begin
	new.updated_at = now();
	return new;
end $$;

-- Entities ---------------------------------------------------------------------------------------

create table tier (
	tier_id uuid primary key default uuidv7(),
	name text not null,
	position integer not null,
	enabled boolean not null default true,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now(),
	deleted_at timestamptz
);

create table tenant (
	tenant_id uuid primary key default uuidv7(),
	slug text not null check (slug ~ '^[a-z0-9-]{3,40}$'),
	name text not null,
	status text not null default 'active' check (status in ('pending', 'active', 'suspended', 'deleted')),
	status_reason text,
	created_by_account_id uuid,
	tier_id uuid references tier on delete restrict,
	tier_override_id uuid references tier on delete restrict,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now(),
	deleted_at timestamptz
);
create unique index tenant_slug on tenant (slug) where deleted_at is null;

create table account (
	account_id uuid primary key default uuidv7(),
	github_id bigint,
	github_login text,
	name text,
	login_email text,
	platform_role text not null default 'none' check (platform_role in ('admin', 'none')),
	disabled_at timestamptz,
	refresh_token_enc text,
	refresh_token_expires_at timestamptz,
	refresh_error text,
	refresh_error_at timestamptz,
	-- Folded in from user_pref.
	ai_opt_out boolean not null default false,
	batch_edits boolean not null default true,
	current_tenant_id uuid references tenant on delete restrict,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now(),
	deleted_at timestamptz,
	-- An erased account is a tombstone, with neither (§7).
	constraint account_identity check (
		deleted_at is not null
		or (github_id is not null and github_login is not null)
		or (login_email is not null and name is not null))
);
create unique index account_github_id on account (github_id) where deleted_at is null;
create unique index account_login_email on account (lower(login_email)) where deleted_at is null;

alter table tenant add foreign key (created_by_account_id) references account on delete restrict;

create table installation (
	installation_id uuid primary key default uuidv7(),
	github_installation_id bigint not null,
	tenant_id uuid references tenant on delete restrict,
	github_account_login text not null,
	github_account_type text check (github_account_type in ('User', 'Organization')),
	github_account_id bigint,
	sender_github_id bigint,
	repository_selection text check (repository_selection in ('all', 'selected')),
	claimed_by_account_id uuid references account on delete restrict,
	claimed_at timestamptz,
	suspended_at timestamptz,
	removed_at timestamptz,
	token_error text,
	token_error_at timestamptz,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now(),
	deleted_at timestamptz
);
create unique index installation_github_installation_id on installation (github_installation_id)
	where deleted_at is null;
create index installation_tenant on installation (tenant_id);

create table project (
	project_id uuid primary key default uuidv7(),
	tenant_id uuid not null references tenant on delete restrict,
	installation_id uuid not null references installation on delete restrict,
	github_repo_id bigint not null,
	owner text not null,
	repo text not null,
	hidden boolean not null default false,
	pinned boolean not null default false,
	over_limit boolean not null default false,
	config_json jsonb,
	last_sync_at timestamptz,
	last_error text,
	sync_started_at timestamptz,
	sync_again boolean not null default false,
	last_webhook_at timestamptz,
	failing_since timestamptz,
	fail_count integer not null default 0,
	edit_state text check (edit_state in ('pending', 'edits-not-merged', 'needs-merge-by-hand')),
	edit_detail text,
	edit_pr integer,
	uninstalled_at timestamptz,
	initialised_at timestamptz,
	accept_claimed_at timestamptz,
	approve_edits_at timestamptz,
	approve_edits_by_account_id uuid references account on delete restrict,
	approve_edits_tenant_id uuid references tenant on delete restrict,
	approving_pr integer,
	approving_at timestamptz,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now(),
	deleted_at timestamptz
);
create unique index project_github_repo_id on project (github_repo_id) where deleted_at is null;
create unique index project_owner_repo on project (owner, repo) where deleted_at is null;
create index project_tenant on project (tenant_id);

create table tenant_membership (
	tenant_membership_id uuid primary key default uuidv7(),
	tenant_id uuid not null references tenant on delete restrict,
	account_id uuid not null references account on delete restrict,
	role text not null check (role in ('admin', 'member')),
	source text not null default 'signup' check (source in ('signup', 'invited', 'github')),
	joined_at timestamptz not null default now(),
	invited_by_account_id uuid references account on delete restrict,
	github_synced_at timestamptz,
	last_seen_at timestamptz,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now(),
	deleted_at timestamptz
);
create unique index tenant_membership_pair on tenant_membership (tenant_id, account_id)
	where deleted_at is null;
create index tenant_membership_account on tenant_membership (account_id);

create table project_membership (
	project_membership_id uuid primary key default uuidv7(),
	account_id uuid not null references account on delete restrict,
	project_id uuid not null references project on delete restrict,
	role text not null check (role in ('none', 'viewer', 'editor', 'maintainer')),
	source text not null default 'manual' check (source in ('manual', 'github')),
	may_accept boolean not null default false,
	granted_by_account_id uuid references account on delete restrict,
	granted_at timestamptz not null default now(),
	synced_at timestamptz,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now(),
	deleted_at timestamptz
);
create unique index project_membership_pair on project_membership (account_id, project_id)
	where deleted_at is null;
create index project_membership_project on project_membership (project_id);

create table invitation (
	invitation_id uuid primary key default uuidv7(),
	tenant_id uuid not null references tenant on delete restrict,
	github_id bigint,
	github_login text,
	email text,
	by_email boolean not null default false,
	role text not null default 'member' check (role in ('admin', 'member')),
	project_roles_json jsonb not null default '{}',
	token_hash text not null unique,
	invited_by_account_id uuid references account on delete restrict,
	expires_at timestamptz not null,
	accepted_at timestamptz,
	revoked_at timestamptz,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now(),
	deleted_at timestamptz,
	constraint invitation_to check (github_id is not null or by_email)
);
create index invitation_tenant on invitation (tenant_id);
create index invitation_github on invitation (github_id);

create table support_session (
	support_session_id uuid primary key default uuidv7(),
	tenant_id uuid not null references tenant on delete restrict,
	account_id uuid not null references account on delete restrict,
	reason text not null,
	started_at timestamptz not null default now(),
	expires_at timestamptz not null,
	ended_at timestamptz,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now(),
	deleted_at timestamptz
);
create index support_session_account on support_session (account_id, expires_at);

create table slack_link (
	slack_link_id uuid primary key default uuidv7(),
	account_id uuid not null references account on delete restrict,
	slack_team_id text not null,
	slack_user_id text not null,
	digest boolean not null default true,
	digest_sent_on date,
	linked_at timestamptz not null default now(),
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now(),
	deleted_at timestamptz
);
create unique index slack_link_pair on slack_link (account_id, slack_team_id) where deleted_at is null;
create unique index slack_link_slack_user on slack_link (slack_team_id, slack_user_id)
	where deleted_at is null;

create table tier_quota (
	tier_quota_id uuid primary key default uuidv7(),
	tier_id uuid not null references tier on delete restrict,
	quota text not null,
	value bigint check (value >= 0),
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now(),
	deleted_at timestamptz
);
create unique index tier_quota_pair on tier_quota (tier_id, quota) where deleted_at is null;

create table feature_flag (
	feature_flag_id uuid primary key default uuidv7(),
	key text not null,
	label text not null,
	enabled boolean not null default true,
	min_tier_id uuid references tier on delete restrict,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now(),
	deleted_at timestamptz
);
create unique index feature_flag_key on feature_flag (key) where deleted_at is null;

create table tenant_flag_override (
	tenant_flag_override_id uuid primary key default uuidv7(),
	tenant_id uuid not null references tenant on delete restrict,
	feature_flag_id uuid not null references feature_flag on delete restrict,
	enabled boolean not null,
	reason text not null,
	expires_at timestamptz,
	set_by_account_id uuid references account on delete restrict,
	set_at timestamptz not null default now(),
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now(),
	deleted_at timestamptz
);
create unique index tenant_flag_override_pair on tenant_flag_override (tenant_id, feature_flag_id)
	where deleted_at is null;

create table tenant_quota_override (
	tenant_quota_override_id uuid primary key default uuidv7(),
	tenant_id uuid not null references tenant on delete restrict,
	quota text not null,
	value bigint check (value >= 0),
	reason text not null,
	expires_at timestamptz,
	set_by_account_id uuid references account on delete restrict,
	set_at timestamptz not null default now(),
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now(),
	deleted_at timestamptz
);
create unique index tenant_quota_override_pair on tenant_quota_override (tenant_id, quota)
	where deleted_at is null;

create table billing_price (
	billing_price_id uuid primary key default uuidv7(),
	tier_id uuid not null references tier on delete restrict,
	interval text not null check (interval in ('month', 'year')),
	provider text not null,
	amount_minor integer not null check (amount_minor >= 0),
	currency text not null default 'GBP',
	active boolean not null default true,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now(),
	deleted_at timestamptz
);
create unique index billing_price_triple on billing_price (tier_id, interval, provider)
	where deleted_at is null;

create table subscription (
	subscription_id uuid primary key default uuidv7(),
	tenant_id uuid not null references tenant on delete restrict,
	tier_id uuid not null references tier on delete restrict,
	billing_price_id uuid references billing_price on delete restrict,
	provider text not null,
	provider_ref text,
	status text not null default 'incomplete'
		check (status in ('incomplete', 'active', 'past_due', 'cancelled')),
	current_period_end timestamptz,
	cancel_at_period_end boolean not null default false,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now(),
	deleted_at timestamptz
);
create index subscription_tenant on subscription (tenant_id);

create table checkout (
	checkout_id uuid primary key default uuidv7(),
	tenant_id uuid not null references tenant on delete restrict,
	subscription_id uuid not null references subscription on delete restrict,
	status text not null default 'open' check (status in ('open', 'complete', 'abandoned')),
	created_by_account_id uuid references account on delete restrict,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now(),
	deleted_at timestamptz
);

create table error_group (
	error_group_id uuid primary key default uuidv7(),
	fingerprint text not null unique,
	source text not null check (source in ('server', 'client')),
	route text,
	message text not null,
	first_seen timestamptz not null default now(),
	last_seen timestamptz not null default now(),
	occurrences integer not null default 1,
	resolved_at timestamptz,
	resolved_by_account_id uuid references account on delete restrict,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now(),
	deleted_at timestamptz
);
create index error_group_last_seen on error_group (last_seen desc);

create table pending_edit (
	pending_edit_id uuid primary key default uuidv7(),
	project_id uuid not null references project on delete restrict,
	account_id uuid not null references account on delete restrict,
	file text,
	item_id text not null,
	op jsonb not null,
	base text,
	claimed_at timestamptz,
	conflict text,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now(),
	deleted_at timestamptz
);
create index pending_edit_project on pending_edit (project_id, created_at);

-- Extensions -------------------------------------------------------------------------------------

create table tenant_setting (
	tenant_id uuid primary key references tenant on delete restrict,
	join_by_github boolean not null default true,
	access text not null default 'github' check (access in ('github', 'managed')),
	default_project_role text not null default 'none'
		check (default_project_role in ('none', 'viewer', 'editor')),
	ai_enabled boolean not null default true,
	batch_edits_default boolean not null default true,
	email_members boolean not null default false,
	slack_webhook_enc text,
	digest_origin text,
	digest_sent_on date,
	digest_last_error text,
	digest_failed_at timestamptz,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now(),
	deleted_at timestamptz
);

create table account_email (
	account_id uuid primary key references account on delete restrict,
	email text,
	confirmed_at timestamptz,
	digest boolean not null default true,
	digest_sent_on date,
	origin text,
	confirms integer not null default 0,
	confirms_from timestamptz,
	confirm_sent_at timestamptz,
	problem text,
	asked_at timestamptz,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now(),
	deleted_at timestamptz
);

create table billing_customer (
	tenant_id uuid not null references tenant on delete restrict,
	provider text not null,
	provider_ref text not null,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now(),
	deleted_at timestamptz,
	primary key (tenant_id, provider)
);

create table slack_installation (
	tenant_id uuid primary key references tenant on delete restrict,
	slack_team_id text not null,
	slack_team_name text not null,
	bot_token_enc text,
	bot_user_id text,
	origin text not null,
	installed_by_account_id uuid references account on delete restrict,
	installed_at timestamptz not null default now(),
	last_error text,
	failed_at timestamptz,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now(),
	deleted_at timestamptz,
	-- Removing it clears the token (§4).
	constraint slack_installation_token check (deleted_at is not null or bot_token_enc is not null)
);
create index slack_installation_team on slack_installation (slack_team_id);

-- Left to PM94, which designs settings to features.md's *Settings in data*.
create table platform_setting (
	key text primary key,
	value_json jsonb not null,
	updated_by_account_id uuid references account on delete restrict,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now()
);

-- Records ----------------------------------------------------------------------------------------

create table audit_entry (
	audit_entry_id uuid primary key default uuidv7(),
	tenant_id uuid references tenant on delete restrict,
	actor_account_id uuid references account on delete restrict,
	action text not null,
	target text,
	data_json jsonb,
	created_at timestamptz not null default now()
);
create index audit_entry_tenant on audit_entry (tenant_id, created_at desc);

create table edit_attempt (
	edit_attempt_id uuid primary key default uuidv7(),
	project_id uuid not null references project on delete restrict,
	account_id uuid references account on delete restrict,
	item_id text not null,
	op text not null,
	base_oid text,
	commit_oid text,
	pr_number integer,
	error text,
	rule text,
	created_at timestamptz not null default now()
);
create index edit_attempt_project on edit_attempt (project_id, created_at desc);

create table edit_commit (
	edit_commit_id uuid primary key default uuidv7(),
	project_id uuid not null references project on delete restrict,
	oid text not null,
	created_at timestamptz not null default now(),
	unique (project_id, oid)
);

create table error_occurrence (
	error_occurrence_id uuid primary key default uuidv7(),
	ref text not null unique,
	fingerprint text not null references error_group (fingerprint) on delete restrict,
	source text not null check (source in ('server', 'client')),
	route text,
	method text,
	status integer,
	message text not null,
	stack text,
	account_id uuid references account on delete restrict,
	tenant_id uuid references tenant on delete restrict,
	project_id uuid references project on delete restrict,
	version text,
	created_at timestamptz not null default now()
);
create index error_occurrence_created on error_occurrence (created_at desc);
create index error_occurrence_fingerprint on error_occurrence (fingerprint, created_at desc);

create table job_run (
	job_run_id uuid primary key default uuidv7(),
	kind text not null,
	trigger text,
	project_id uuid references project on delete restrict,
	tenant_id uuid references tenant on delete restrict,
	started_at timestamptz not null default now(),
	ended_at timestamptz,
	outcome text not null default 'running' check (outcome in
		('running', 'ok', 'failed', 'skipped', 'capped', 'stuck', 'rate limited')),
	error text,
	detail_json jsonb,
	version text,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now()
);
create index job_run_started on job_run (started_at desc);
create index job_run_kind on job_run (kind, started_at desc);
create index job_run_project on job_run (project_id, started_at desc);

create table cron_run (
	cron_run_id uuid primary key default uuidv7(),
	started_at timestamptz not null default now(),
	ended_at timestamptz,
	ok boolean,
	steps_json jsonb not null default '[]',
	version text,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now()
);
create index cron_run_started on cron_run (started_at desc);

create table operations_alert (
	operations_alert_id uuid primary key default uuidv7(),
	key text not null,
	title text not null,
	detail text,
	href text,
	opened_at timestamptz not null default now(),
	notified_at timestamptz,
	closed_at timestamptz,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now()
);
create unique index operations_alert_open on operations_alert (key) where closed_at is null;

create table webhook_delivery (
	webhook_delivery_id uuid primary key default uuidv7(),
	delivery_id text not null unique,
	project_id uuid references project on delete restrict,
	event text not null,
	received_at timestamptz not null default now(),
	outcome text,
	detail text,
	ms integer,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now()
);
create index webhook_delivery_received on webhook_delivery (received_at);

create table feedback (
	feedback_id uuid primary key default uuidv7(),
	account_id uuid not null references account on delete restrict,
	tenant_id uuid references tenant on delete restrict,
	score smallint check (score between 1 and 5),
	comment text not null default '',
	page text not null default '',
	created_at timestamptz not null default now(),
	constraint feedback_not_empty check (score is not null or comment <> '')
);
create index feedback_recent on feedback (created_at desc);
create index feedback_by_account on feedback (account_id, created_at desc);

create table inference_usage (
	inference_usage_id uuid primary key default uuidv7(),
	scope text not null,
	day date not null,
	tokens bigint not null default 0,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now(),
	unique (scope, day)
);

-- One-time tokens: removed a day after they expire, never logged.
create table sign_in_link (
	sign_in_link_id uuid primary key default uuidv7(),
	token_hash text not null unique,
	account_id uuid not null references account on delete restrict,
	next text,
	expires_at timestamptz not null,
	used_at timestamptz,
	created_at timestamptz not null default now()
);
create index sign_in_link_account on sign_in_link (account_id, created_at);

create table setup_state (
	setup_state_id uuid primary key default uuidv7(),
	token_hash text not null unique,
	account_id uuid not null references account on delete restrict,
	tenant_id uuid not null references tenant on delete restrict,
	expires_at timestamptz not null,
	used_at timestamptz,
	created_at timestamptz not null default now()
);

-- Caches -----------------------------------------------------------------------------------------
-- Copies of what is in GitHub, rewritten by the sync (decision 1): natural keys, created_at only.

create schema cache;

create table cache.branch (
	project_id uuid not null references project on delete restrict,
	name text not null,
	head_oid text not null,
	committed_at timestamptz,
	ahead integer,
	behind integer,
	active boolean not null default false,
	pr_json jsonb,
	created_at timestamptz not null default now(),
	primary key (project_id, name)
);

create table cache.branch_file (
	project_id uuid not null references project on delete restrict,
	branch_name text not null,
	path text not null,
	oid text not null,
	created_at timestamptz not null default now(),
	primary key (project_id, branch_name, path)
);

create table cache.blob_parse (
	oid text not null,
	kind text not null check (kind in ('backlog', 'progress', 'config', 'epics')),
	parsed_json jsonb not null,
	parser_version integer not null,
	created_at timestamptz not null default now(),
	primary key (oid, kind)
);

-- doc_blob and blob_text, merged (decision 3). fetched_at drives the 14-day clean-up of batch texts.
create table cache.blob_text (
	oid text primary key,
	text text not null,
	fetched_at timestamptz not null default now(),
	created_at timestamptz not null default now()
);

create table cache.done_item (
	project_id uuid not null references project on delete restrict,
	item_id text not null,
	title text not null,
	last_body text not null,
	removed_oid text not null,
	removed_at timestamptz not null,
	pr_number integer,
	created_at timestamptz not null default now(),
	primary key (project_id, item_id)
);

create table cache.delivery_event (
	project_id uuid not null references project on delete restrict,
	kind text not null check (kind in ('deploy', 'pr', 'run', 'status')),
	key text not null,
	at timestamptz not null,
	sha text,
	data jsonb not null default '{}',
	created_at timestamptz not null default now(),
	primary key (project_id, kind, key)
);
create index delivery_event_by_time on cache.delivery_event (project_id, kind, at desc);

create table cache.history_cursor (
	project_id uuid primary key references project on delete restrict,
	last_commit_oid text,
	present_json jsonb not null default '{}',
	created_at timestamptz not null default now()
);

create table cache.item_inference (
	project_id uuid not null references project on delete restrict,
	item_id text not null,
	source text not null,
	status text not null,
	waiting text,
	model text not null,
	created_at timestamptz not null default now(),
	primary key (project_id, item_id)
);

create table cache.github_rate_budget (
	scope text not null,
	resource text not null,
	remaining integer not null,
	"limit" integer not null,
	reset_at timestamptz not null,
	created_at timestamptz not null default now(),
	primary key (scope, resource)
);

create table cache.stub_subscription (
	ref text primary key,
	status text not null default 'incomplete',
	period_end timestamptz,
	cancel_at_period_end boolean not null default false,
	interval text not null,
	created_at timestamptz not null default now()
);

-- updated_at, on every table that has it ---------------------------------------------------------

do $$
declare
	t text;
begin
	for t in
		select c.table_name from information_schema.columns c
		join information_schema.tables x using (table_schema, table_name)
		where c.table_schema = current_schema() and c.column_name = 'updated_at'
			and x.table_type = 'BASE TABLE'
	loop
		execute format(
			'create trigger %I before update on %I for each row execute function set_updated_at()',
			t || '_updated_at', t);
	end loop;
end $$;

-- Invariants -------------------------------------------------------------------------------------

-- The service keeps an active platform admin.
create function keep_platform_admin() returns trigger language plpgsql as $$
begin
	if old.platform_role = 'admin' and old.disabled_at is null and old.deleted_at is null
		and not exists (
			select 1 from account
			where platform_role = 'admin' and disabled_at is null and deleted_at is null)
	then
		raise exception 'the service must keep an active platform admin' using errcode = '23514';
	end if;
	return null;
end $$;

create constraint trigger account_keeps_platform_admin
	after delete or update of platform_role, disabled_at, deleted_at on account
	deferrable initially deferred for each row execute function keep_platform_admin();

-- A tenant that isn't deleted keeps an active admin.
create function tenant_needs_admin(t uuid) returns void language plpgsql as $$
begin
	if exists (select 1 from tenant where tenant_id = t and status <> 'deleted' and deleted_at is null)
		and not exists (
			select 1 from tenant_membership m join account a using (account_id)
			where m.tenant_id = t and m.role = 'admin' and m.deleted_at is null
				and a.disabled_at is null and a.deleted_at is null)
	then
		raise exception 'tenant % must keep an active admin', t using errcode = '23514';
	end if;
end $$;

create function tenant_membership_changed() returns trigger language plpgsql as $$
begin
	perform tenant_needs_admin(old.tenant_id);
	return null;
end $$;

create constraint trigger tenant_membership_keeps_admin
	after delete or update on tenant_membership
	deferrable initially deferred for each row execute function tenant_membership_changed();

create function account_changed() returns trigger language plpgsql as $$
declare
	t uuid;
begin
	for t in
		select tenant_id from tenant_membership
		where account_id = old.account_id and role = 'admin' and deleted_at is null
	loop
		perform tenant_needs_admin(t);
	end loop;
	return null;
end $$;

create constraint trigger account_tenants_keep_admin
	after delete or update of disabled_at, deleted_at on account
	deferrable initially deferred for each row execute function account_changed();

-- Starting data ----------------------------------------------------------------------------------

insert into tier (name, position) values ('Default', 1);
insert into platform_setting (key, value_json) select 'default_tier', to_jsonb(tier_id::text) from tier;
insert into feature_flag (key, label) values ('ai', 'AI: inferred statuses and Ask');
