-- PM70: whether someone with no GitHub account may accept built items on a project, which an admin
-- gives them apart from editing. For everyone else it is part of being an editor. Real data.
alter table membership add column may_accept boolean not null default false;
