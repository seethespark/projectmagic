-- The service's settings (PM94; docs/data-design-2.md §1). Every value is encrypted by the app under the
-- settings key, secret or not. A row is never deleted: clearing a setting sets its value to null, so its
-- first value is never copied from the environment again.
create table setting (
	setting_id uuid primary key default uuidv7(),
	name text not null,
	value_encrypted text,
	-- Null when the value came from the environment.
	updated_by_account_id uuid references account on delete restrict,
	-- Not the same as updated_at. The log's trigger ignores updated_at and holds no value, so without
	-- this a new value saved by the same person would write no log row. This one is logged.
	value_changed_at timestamptz not null default clock_timestamp(),
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now(),
	deleted_at timestamptz
);
create unique index setting_name on setting (name) where deleted_at is null;
create trigger setting_updated_at before update on setting
	for each row execute function set_updated_at();

insert into projectmagic_log.log_exclusion (table_name, column_name, reason) values
	('setting', 'value_encrypted', 'secret');
select projectmagic_log.shadow('setting');
