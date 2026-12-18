-- PM43: Project Magic's Slack app. A team admin adds it to one Slack workspace, and its bot token is
-- kept encrypted with TOKEN_ENCRYPTION_KEY. `origin` is the address the admin used, for links.
create table slack_install (
	tenant_id bigint primary key references tenant (id) on delete cascade,
	slack_team_id text not null,
	slack_team_name text not null,
	bot_token_enc text not null,
	bot_user_id text,
	origin text not null,
	installed_by bigint references app_user (id) on delete set null,
	installed_at timestamptz not null default now(),
	-- Why Slack last refused a message, for the admin to see.
	last_error text,
	failed_at timestamptz
);
create index slack_install_team on slack_install (slack_team_id);

-- A person's Slack account in one workspace, linked by signing in with Slack, never matched by
-- name or address. Their daily message goes there while `digest` is on.
create table slack_link (
	user_id bigint not null references app_user (id) on delete cascade,
	slack_team_id text not null,
	slack_user_id text not null,
	digest boolean not null default true,
	digest_sent_on date,
	linked_at timestamptz not null default now(),
	primary key (user_id, slack_team_id),
	unique (slack_team_id, slack_user_id)
);
