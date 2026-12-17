-- PM44: a person's own email address, if they give one, and the daily digest sent to it. Nothing but
-- the confirmation is sent before `confirmed_at`. Removing the address keeps the row, with no address,
-- so that removing and adding can't get round the limit on confirmations. `origin` is the address the
-- person used when they set it, for links. Deleting the account deletes the row.
create table user_email (
	user_id bigint primary key references app_user (id) on delete cascade,
	email text,
	confirmed_at timestamptz,
	digest boolean not null default true,
	digest_sent_on date,
	origin text,
	-- Confirmations sent since `confirms_from`, to limit them.
	confirms integer not null default 0,
	confirms_from timestamptz,
	confirm_sent_at timestamptz,
	-- Why the provider won't deliver to the address, shown to its owner.
	problem text
);
