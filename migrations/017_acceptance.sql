-- PM68: acceptance rules. `rule` is the acceptance rule that covered an item, on an `accept` row; with
-- no user, the rule accepted it by itself. `accept_claimed_at` lets one automatic acceptance run at
-- a time for a project.
alter table edit_log add column rule text;
alter table project add column accept_claimed_at timestamptz;
