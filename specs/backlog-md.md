# Reading Backlog.md task folders (PM42, phase 1)

**Status:** proposed. Nothing is built until Nick answers §5.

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

**A spike comes first,** against real repositories including a large one. It settles the exact keys, how finished
work is dated (§3) and what reading a folder on every branch costs. It also settles whether `completed/` counts
towards the 2,000-file limit, since finished tasks pile up there. Over the limit, live tasks are read first and the
project's health panel says the rest were left out.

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
so its date is, in order: the time of its last status change in `workflow_history`, where the file has one; the
commit on main that gave it that status or moved it to `completed/`; its `updated_date`, shown as approximate.
The pull request is the one that made that commit. "Done in 14 days", cycle time and Delivery read these.

**Branches.** A branch may change tasks. Main's files are stored, and for another branch only those that differ
from main, found by listing the folder's tree.

**Read-only.** Edit, Accept, New and drag on the board are not offered, and the edit routes refuse with a code.
Branches and pull requests are matched as usual, so `Backlog: TASK-12` in a PR body works.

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
