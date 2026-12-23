# Reading Backlog.md task folders (PM42, phase 1)

**Status:** design agreed (§5 decided by Nick, 2026-12-23); the read-only build is next.

## 1. What it is for

A team using [Backlog.md](https://github.com/MrLesk/Backlog.md) connects its repository and sees its tasks in
Project Magic's views, without adopting our conventions first. Phase 1 reads only.

## 2. The format

- One markdown file for each task, YAML at the top. The folder is `backlog/`, `.backlog/`, or the one
  `backlog.config.yml` at the root names.
- The config, at the root or as `config.yml` inside the folder, gives `task_prefix`, the team's list of statuses
  and `default_status`. The default list is `To Do`, `In Progress`, `Done`.
- `tasks/` holds live tasks, `completed/` finished ones, `archive/tasks/` work that was dropped, and `drafts/`
  work not yet taken on.
- A file is named with the prefix in lower case (`task-12 - Fix-search.md`) while the id in its YAML is
  `TASK-12`, so the id is read from the YAML. Subtasks are dotted (`TASK-12.1`).

**The spike** (`spikes/backlog-md/RESULT.md`) measured the keys, dating and the cost of branches. `completed/`
counts towards the 2,000-file limit. Over it, `tasks/` is read first, then `completed/` from the highest id down,
and the project's health panel says how many were left out.

## 3. What phase 1 does

**Which repositories.** One with a task folder and no `backlog.md` that has items. A `backlog.md` with items wins,
and the project says so: a notice that `backlog.md` is being used and the task folder is not.
One with none doesn't count, because setting up a repository may already have added an empty one.

**Setting up.** Today `initialiseRepo` adds `backlog.md` and `bugs.md` and a section to `AGENTS.md` and
`CLAUDE.md` telling agents to work in them. Where it finds a task folder or `backlog.config.yml` it adds none of
those. Repositories already set up keep their empty files, which no longer hide the tasks; the added agent section
is theirs to remove, and the project's health panel says so.

**Each task becomes an item:** its title, its text, and a meta line made from the YAML.

| Backlog.md | Item |
| --- | --- |
| the last status in the team's list | `done` |
| `To Do`, `In Progress`, `Blocked`, `In Review` | `todo`, `in progress`, `blocked`, `in review` |
| any other status | no stated status; the status engine works it out, as for a `backlog.md` item with none |
| `dependencies` | what it waits on |
| `assignee` (a list) | `For:`, see below |
| `priority`, `labels` | shown as they are |
| a file in `completed/` | `done` |
| a file in `archive/` or `drafts/` | not read |

**Assignees.** A known agent's name maps to its path (`@claude` to `agent.claude`, `@codex` to `agent.openai`);
any other to `person.<name>`. `For:` holds one value: the first person, or else the first agent. The item shows
every assignee.

**When work was finished.** Our `done` comes from the commit that removes an item. A finished task stays on main,
so on the first sync its date is, in order: `workflow_history` (the first entry of the latest unbroken run of the
done status), `completed_date`, or `updated_date` shown as approximate; no pull request is attached. A task that
becomes done after that is dated, and given its pull request, by the commit the sync sees. "Done in 14 days",
cycle time and Delivery read these.

- **A date stays put.** It is stored when the task is first seen as done, and changes only if the task is reopened
  and finished again. Later edits to the file, which move `updated_date`, don't move it.
- **An approximate date** (from `updated_date`) shows in Done, marked as approximate, and is left out of cycle time,
  "Done in 14 days" and Delivery. A team's first figures start from what we saw happen or the file records.
- **With no date**, the task is listed last in Done and counted in no figure.

**Branches.** A branch may change tasks. Main's files are stored, and for another active branch only those it has
changed since its merge base with main: where its folder's tree id differs from main's, one compare gives them. Shown over main's, a task the branch changed is
the branch's version and one it added comes after; a task it deleted or archived still shows as main has it. At most
200 task files a branch are read, from the compare's first 300 changed files. A failure to read a branch's tasks leaves that branch showing main's, and the sync
goes on.
The branches committed to most recently are read first, within the time limit. A branch's changed files' ids are
kept in `cache.blob_text` until its head moves or main takes in its commits, so it is compared once. A branch with no history in common with main is
remembered as having none, and shows main's tasks. The health panel
says how many branches weren't read.

**Old prefixes.** A team that changes `task_prefix` leaves old ids in `dependencies` (`task-100.1` where the task is
now `BACK-100.1`). A dependency that matches no id, without case, matches the one task with the same number.

**Keeping finished dates** (data design, approved by Nick on 2026-12-23). `cache.done_item`
can't hold them: it needs a removing commit and a date, and a finished task may have neither. A new table:

| `cache.task_finished` | |
| --- | --- |
| `project_id` | the project; with `item_id`, the primary key |
| `item_id` | the task's id |
| `finished_at` | timestamp, or none where no date is known |
| `is_approximate` | true where it came from `updated_date` |
| `commit_oid`, `pr_number` | set only where a sync saw the task become done |
| `created_at` | when we first saw it done |

A row is written when a task is first seen done. Like the rest of `cache`, the table has no shadow log, and it
holds no names. Unlike the rest, it can't be fully rebuilt (`docs/data-design.md` says `cache` can be): if it is
emptied, a date a sync saw falls back to what the file says. The exception is recorded in `PROGRESS.md`.

- **First seen done isn't always became done.** A read can stop early, at the time limit or the 2,000 files. A task
  is dated from a commit only if an earlier sync read it as not done, or the commits just walked made it done: they
  changed its status to the done one, moved it to `completed/` when it wasn't done before, or added it already done.
  The sync tells by comparing with what the last one read. A task reopened and finished again between two syncs
  gets the new date where its `workflow_history` records it. Any other task is dated from its file, as on the first sync.
- **At most 25 tasks a sync are dated from a commit**, since each takes two requests to GitHub. The rest are dated
  from their files.
- **A renamed prefix is not new work.** A task whose id has gone, and whose number now appears under another prefix,
  is the same task: its stored date moves to the new id. A number that two ids share is not guessed at.
- **An unread task isn't a reopened one.** A row is deleted only when the task was read and isn't done, or its file
  is no longer in `tasks/` or `completed/` on main. A read that was cut short deletes nothing for the files it
  didn't reach.
- **Deleting a team.** `purgeDeletedTenants` (`server/platform.ts`) lists each cache table by hand: this one is
  added there when it is made.

**Time.** Fetching a folder stops after a set time, and the health panel says it was cut short, so a folder of slow
files can't hold up the sync. Parsing has a limit of its own, so what was fetched is shown, and the next sync goes on
from there.

**Stored copies.** The parsed folder is one row in `cache.blob_parse`. A new copy replaces the project's last one,
unless another project's branch points at it.

**The List.** Done tasks are sent without their text, which is on each task's own page: a folder can hold a thousand.

**Read-only.** Edit, Accept, New and drag on the board are not offered, and the edit routes refuse with a code.
Pull requests are matched as usual, so `Backlog: TASK-12` in a PR body works. Branches are too, and Backlog.md's
own `tasks/task-12-search` counts for these projects.

**Limits.** At most 2,000 task files, 64 KB each, read by blob and cached by oid as other files are. A file that
can't be parsed is listed on the project's health panel and left out.

## 4. Ids

Our ids are `[A-Z]{1,4}[0-9]+[a-z]?` or a dotted number (`spec.md` §5.1). `TASK-12` is neither.

**Proposed:** accept a third form, a prefix of 1 to 10 letters, `-`, a number, and optional dotted parts
(`TASK-12.1`), **only for items read from a Backlog.md folder**, keeping the id as the team writes it. The
alternative, rewriting it to `TASK12`, would fit today's rules but show an id the team never uses and can't
express subtasks.

Branch names match it in lower case (`feat/task-12-search`). The id patterns are written out separately in
`core/meta.ts`, `branchref.ts`, `crossref.ts`, `render.ts` and `backlog.ts`: they become one shared definition,
tested with the new form there and in PR bodies, `<repo>:<id>` references and item URLs.
`specs/conventions.md` says the form is read, not one we ask anyone to adopt.

## 5. Decided (Nick, 2026-12-23)

1. Ids are kept as the team writes them: they must not change.
2. A `backlog.md` with items wins, and a message tells people so.
3. Read-only is enough for a first version, though the feature is worth little until editing follows.
4. **Only selected plans have it.** A feature flag, `backlog_md` (`spec.md` §17.6), added by a migration
   **switched off**; a platform admin turns it on and picks the lowest tier. Where it is off, a task folder is not
   read and setup behaves as today.

**Success signal (PM97).** `backlog_md.synced`: a project's tasks read.

**Threats (STRIDE).**
- *Spoofing:* none new; files come from the installation's repository, as today.
- *Tampering:* nothing is written.
- *Repudiation:* none new.
- *Information disclosure:* the same project permission covers these items as any other.
- *Denial of service:* the file count and size limits above; YAML is parsed with aliases limited.
- *Elevation of privilege:* none; edit routes refuse these projects.
