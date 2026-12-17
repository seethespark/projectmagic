-- PM70: people with no GitHub account. They are invited by email and sign in with a link sent to
-- them, so `login_email` is who they are, and is only ever set from a link opened in that inbox.
-- Real data.
alter table app_user alter column github_id drop not null;
alter table app_user alter column github_login drop not null;
alter table app_user add column login_email text;
alter table app_user add constraint app_user_identity check (
	(github_id is not null and github_login is not null) or (login_email is not null and name is not null)
);
create unique index app_user_login_email on app_user (lower(login_email));

-- Whether a team takes such members. Off, the ones it has can open nothing.
alter table tenant_setting add column email_members boolean not null default false;

-- An invitation is to a GitHub account or to an address. The address goes once it is settled.
alter table invitation alter column github_id drop not null;
alter table invitation alter column github_login drop not null;
alter table invitation add column email text;
alter table invitation add column by_email boolean not null default false;
alter table invitation add constraint invitation_to check (github_id is not null or by_email);

-- A link to sign in: single use, short lived, its token kept only as a hash.
create table sign_in_link (
	token_hash text primary key,
	user_id bigint not null references app_user (id) on delete cascade,
	next text,
	created_at timestamptz not null default now(),
	expires_at timestamptz not null,
	used_at timestamptz
);
create index sign_in_link_user on sign_in_link (user_id, created_at);
