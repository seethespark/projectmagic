# Backlog.md task folders (PM42)

**Status:** phase 1 (read-only, §1–§5) and the three slices of phase 2 (editing, §6: change and comment, add, remove)
are built.

## 1. What it is for

A team using [Backlog.md](https://github.com/MrLesk/Backlog.md) connects its repository and sees its tasks in
Project Magic's views, without adopting our conventions first. Phase 1 reads only; phase 2 is §6.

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

## 6. Phase 2: editing

Nick asked for this design on 2026-12-24, to be built once its review is happy. Where it says *refused*, nothing is
written and the reason is shown.

### 6.1 What can be changed, in three slices

| Slice | Operations |
| --- | --- |
| A | change a task's status, title, assignees, priority, labels and text (the item form, and the Board's drop); comment on it |
| B | add a task, from the New page and Slack's raise |
| C | remove a task, as Backlog.md's *archive* does |

Not offered: moving and reordering (their `ordinal`), changing an id or dependencies, batch edits, Accept (their
tasks have no `built`), plan tasks and epics. Where one of these has a control, it stays hidden or refused as now.

### 6.2 How an edit is written

The same path as for `backlog.md` (`spec.md` §10.2–§10.3): the `projectmagic` branch, the person's own GitHub
access, a pull request merged at once unless `auto_merge` is false. An edit changes one task file.

- **Which file.** Each stored item keeps its file's path and blob id. The browser sends only the task id. The path
  is read from our copy and must still be `<folder>/tasks/<name>.md` holding that id; if not, the edit is refused
  and a sync asked for. A task in `completed/` is not editable. A folder under `.github/` or `.claude/`, or any path
  `steering()` names, is never written.
- **Conflicts.** The form remembers the file's blob id. If the file has changed since, it is the usual conflict
  (theirs and mine, **Save mine** or reopen). A Board drop has no base and applies to the file as it is.
- **Only what was edited changes.** A changed YAML key has its own lines replaced, written as Backlog.md would
  write them; a new key goes at the end of the YAML. Every other byte, the line endings included, is kept. A file we
  can only read by quoting a bare `@name` is patched the same way, its other lines untouched. A file that mixes
  line endings is refused.
- **The check before writing** is on the whole YAML mapping, not on our parsed task, which drops keys it doesn't use.
  The mapping is read before and after: only the keys this edit names may differ, none may appear or go unless named,
  and each named key must hold exactly the intended value. The text under the YAML must likewise be the old text, or
  exactly the intended one. A file with a repeated top-level key is refused.
- **`onStatusChange` is never written.** Backlog.md runs it with `sh -c` when the task's status next changes. No
  operation may add, change or remove it, a new task never has it, and the check above refuses a result where it
  differs.
- **Dates.** `updated_date` is set on every edit, as `YYYY-MM-DDTHH:mm:ssZ`; so are `created_date` and a comment's
  `created:`. Older forms already in a file are left as they are.
- **History.** A status change appends `at`, `from` and `status` to `workflow_history`, starting the list if the file
  has none, as Backlog.md does.
- **Field stamps.** A change to the status, assignees or labels, or to the text, stamps `status`, `assignee`,
  `labels` or `content` under `field_updated_at`, which Backlog.md uses to decide which branch's copy wins. The stamp
  is ISO 8601 with milliseconds, and later than the one it replaces.
- **Finishing with open criteria.** A move to the last status while acceptance criteria or Definition of Done items
  are unchecked asks first, on the form and on a Board drop, as Backlog.md does. Going on leaves them unchecked.
- **Status** is chosen from the team's own list and written as they spell it. A Board column writes their status of
  that name (§3's table; Done is their last one). A column they have no status for refuses the drop.
- **Assignees** are edited as the list they are, not as our `For:`.
- **Text** is the markdown under the YAML. It is refused if it drops or repeats one of the file's `<!-- … -->`
  section markers, since Backlog.md finds its sections by them.
- **Comments** go where Backlog.md keeps them: a `## Comments` section between `<!-- COMMENTS:BEGIN -->` and
  `<!-- COMMENTS:END -->`, each as `author:`, `created:`, then the text between two `---` lines. A file holding the
  older `COMMENT:BEGIN` blocks takes no comment, since Backlog.md would not show ours. A comment with a line
  of `---`, or a `<!-- COMMENT` marker, is refused, as Backlog.md refuses it. A new section goes after the
  implementation notes, or else the plan, or else where Backlog.md puts it next (before the final summary; after the
  Definition of Done, the acceptance criteria or the description), or else at the end. We add no `Comment:` flag or
  `For:` change: their format has no place for the first. The comment is still posted to the task's open pull requests.
- **Ids never change.** The title can. Backlog.md renames the file to match; we don't, so the old name stays until
  the title is next changed there.

### 6.3 Adding (slice B)

The id is the team's `task_prefix` in capitals, then one more than the highest number with it in `tasks/`,
`completed/`, `archive/tasks/`, `drafts/` and every active branch read, padded to `zero_padded_ids`. The file is
`tasks/<prefix in lower case>-<n> - <name>.md`, where `<name>` is the title as Backlog.md's `sanitizeFilename` makes
it: `<>:"/\|?*` become `-`; `'(),!@#$%^&+=[]{};` are dropped; spaces become `-`, runs of `-` become one and those at
the ends go; nothing left is `untitled`. Backlog.md doesn't shorten a long name; we cut ours to 200 bytes, so that the file can be made. The file has `id`, `title`, `status` (`default_status`),
`assignee`, `created_date`, `updated_date`, `labels`, `dependencies` and a `workflow_history` of one entry (`at`,
`status`), and the text under `## Description` with its
markers. A file of that name is never overwritten.

As built: the numbers are read from the file names on main and on the `projectmagic` branch at the moment of adding,
and from every id already read from a branch. Nothing locks between that and the commit, so two adds at the same
moment can give two files one number, as two branches can with Backlog.md itself; the List then says an id is repeated.
`assignee`, `labels` and `priority` are what the form was given, and `dependencies` is empty. A prefix that isn't one
to ten letters is refused. From Slack, the description is the report (who raised it, and what they typed, quoted, with
`<!--` broken so it opens no section), and a bug gets the label `bug`.

### 6.4 Removing (slice C)

A move to `archive/tasks/` (`completed/` for a done task), as `backlog task archive` does: one commit that adds the
new path and removes the old, made with GitHub's tree API.

As built: only a task in `tasks/` can be removed, from its edit form, and only if its file is still the one the form
opened; one changed since says so and links the form again. The bytes are moved unchanged. The commit is built on the branch's head and the branch is moved without force, so
a change made meanwhile is read again rather than lost. A file of that name at the destination refuses the move.

### 6.5 What else changes

- **Pending edits.** With `auto_merge` off, or a merge refused, the `projectmagic` branch's tasks are read as
  another branch's are (§3), so the task shows as pending.
- **`readOnly`** stops meaning "a task folder": the project says which operations it offers, and every action and
  route checks that, not only the page. Branch views stay read-only.
- **The App approving its own edits** (`spec.md` §10.2a) does not cover task files: where main wants a review, the
  pull request waits for a person.
- **People with no GitHub account** edit as they do a `backlog.md`, within the same `can()` checks.
- **Flag, help and specs.** The same `backlog_md` flag. Help and `spec.md` §10 change with each slice.
- **Schema.** No new table or column; the stored parse gains fields and its parser version rises.

### 6.6 Not yet checked

The formats above were read from Backlog.md's source on 2026-12-24. Each slice is tested by writing a file and
reading it back with our parser, including titles, labels and assignees holding newlines, quotes, `: `, `#` and
`---`, which must change no other key; slice A also runs `backlog task view` on an edited copy of a real file, once, by
hand, and records the result here.

The writer (`core/task-write.ts`) was run on 2026-12-24 over the 1,068 task files of Backlog.md's own repository, with
a new title, status, label, assignee and comment on each: none was refused. That checks our reading of the result, not
the tool's.

`backlog task view` of Backlog.md 2.0.6 was run by hand on 2026-12-24 over a copy of one of its own task files, edited
by the writer (title, status, priority, label, assignee and comment): it showed every value as written, with the
history entry and the comment.

As built in slice A: the App neither approves nor merges a change to a task file for someone with no GitHub account, so
theirs waits on the edits pull request for someone who can merge it. All pending edits share that pull request
(spec §10.2), so the next edit by someone with an account merges both, on that account's rights, as with a pending
change to `backlog.md`.

The reviewer of slice B ran `backlog task view` and `backlog task list`, from Backlog.md's source (`d0ccdd5`), on a task
made by `writeNewTask` (every value shown, the padded id and a title with `'`, `#` and `/` included), and its parser over
6,984 hostile new tasks that the writer accepted: each value came back as given and no file had `onStatusChange`.

**Success signal (PM97).** `item.changed`, as for any edit.

**Threats (STRIDE).**
- *Spoofing:* none new; edits are made as the signed-in person, as in `spec.md` §10.
- *Tampering:* the browser names a task id, never a path; one file under `<folder>/tasks/` is written, against the
  blob it was read from. The whole-mapping check (§6.2) stops an input (a title with a newline, a label with YAML in
  it) adding or changing a key; above all `onStatusChange`, which would run a command on a teammate's computer.
- *Repudiation:* every edit is in `edit_attempt` and the commit.
- *Information disclosure:* only the project's own task files are read.
- *Denial of service:* the 64 KB file limit holds for what we write; adding reads file names, not every file.
- *Elevation of privilege:* the folder comes from the repository's config, so paths that steer agents or workflows
  are refused whatever it says.
