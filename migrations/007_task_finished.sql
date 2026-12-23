-- Reading a Backlog.md folder (PM42; specs/backlog-md.md §3, approved by Nick 2026-12-23).

-- When each finished task was finished. A cache, with one exception to what the others promise: a
-- date a sync saw happen can't be rebuilt from GitHub. No names and no text.
create table cache.task_finished (
	project_id uuid not null references project on delete restrict,
	item_id text not null,
	finished_at timestamptz,
	is_approximate boolean not null default false,
	commit_oid text,
	pr_number integer,
	created_at timestamptz not null default now(),
	primary key (project_id, item_id)
);

-- Only selected plans have it, so it starts off.
insert into feature_flag (key, label, enabled) values ('backlog_md', 'Backlog.md task folders', false);
