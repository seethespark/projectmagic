-- PM71: the App's approval of edits where main needs a review (spec.md §10.2a). Off until an admin of
-- the repository turns it on. It belongs to the team it was turned on in: a project that moves to
-- another team has it off.
alter table project add column approve_edits_at timestamptz;
alter table project add column approve_edits_by bigint references app_user (id) on delete set null;
alter table project add column approve_edits_tenant bigint references tenant (id) on delete set null;
-- The pull request the App is approving, set before it approves and cleared once it is merged or the
-- approval is withdrawn. One left here is withdrawn by the next sync.
alter table project add column approving_pr integer;
alter table project add column approving_at timestamptz;

-- Every commit Project Magic made on a projectmagic branch, its merges of main included. Only a pull
-- request made wholly of these is approved.
create table edit_commit (
	project_id bigint not null references project (id) on delete cascade,
	oid text not null,
	at timestamptz not null default now(),
	primary key (project_id, oid)
);
