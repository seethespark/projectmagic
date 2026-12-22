# Reading Backlog.md task folders (PM42, phase 1)

**Status:** proposed. Nothing is built until Nick answers §5.

## 1. What it is for

A team using [Backlog.md](https://github.com/MrLesk/Backlog.md) connects its repository and sees its tasks in
Project Magic's views, without adopting our conventions first. Phase 1 reads only.

## 2. The format, as its documentation gives it

- One markdown file for each task, YAML at the top, in `backlog/tasks/` (or `.backlog/`, or the folder
  `backlog.config.yml` names), named like `task-12 - Fix-search.md`.
- Ids have a prefix the team chooses (`TASK-12`, `BACK-42`), and subtasks are dotted (`TASK-12.1`).
- Statuses are the team's own list; the default is `To Do`, `In Progress`, `Done`.

A spike reads real repositories and settles the exact keys, the config file and the folders for finished and
archived tasks before the parser is written.

## 3. What phase 1 does

**Which repositories.** Only one with no `backlog.md`: ours wins where both are present. No new setting; the
folder is found where Backlog.md puts it.

**Each task becomes an item:** its title, its text, and a meta line made from the YAML.

| Backlog.md | Item |
| --- | --- |
| `To Do`, `In Progress`, `Done` | `todo`, `in progress`, `done` |
| `Blocked`, `In Review` | `blocked`, `in review` |
| any other status | no stated status; the status engine works it out, as for a `backlog.md` item with none |
| `dependencies` | what it waits on |
| `assignee` | `For:`, `person.<name>` for `@name` |
| `priority`, `labels` | shown as they are |
| a task in the finished folder | done |

**Read-only.** Edit, Accept, New and drag on the board are not offered, and the edit routes refuse with a code.
Branches and pull requests are matched as usual, so `Backlog: TASK-12` in a PR body works.

**Limits.** At most 2,000 task files, 64 KB each, read by blob and cached by oid as other files are. A file that
can't be parsed is listed on the project's health panel and left out.

## 4. Ids

Our ids are `[A-Z]{1,4}[0-9]+[a-z]?` or a dotted number (`spec.md` §5.1). `TASK-12` is neither.

**Proposed:** accept a third form, `PREFIX-number` with optional dotted parts (`TASK-12.1`), **only for items read
from a Backlog.md folder**, keeping the id exactly as the team writes it. The alternative, rewriting it to
`TASK12`, would fit today's rules but show an id the team never uses and can't express subtasks.

The id grammar is used by branch names, PR bodies, `<repo>:<id>` references and item URLs, so each gets tests
with the new form, and `specs/conventions.md` says it is read, not one we ask anyone to adopt.

## 5. To decide

1. **Ids** (§4): keep them as written, as proposed?
2. **Both present:** should `backlog.md` win, as proposed, or should both be shown together?
3. **Editing** is the next phase. Is read-only enough to ship by itself? Proposed: yes.

**Success signal (PM97).** `backlog_md.synced`: a project's tasks read.

**Threats (STRIDE).**
- *Spoofing:* none new; files come from the installation's repository, as today.
- *Tampering:* nothing is written.
- *Repudiation:* none new.
- *Information disclosure:* the same project permission covers these items as any other.
- *Denial of service:* the file count and size limits above; YAML is parsed with aliases limited.
- *Elevation of privilege:* none; edit routes refuse these projects.
