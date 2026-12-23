# Spike: reading Backlog.md task folders (PM42)

**Question** (`specs/backlog-md.md` §2): what are the exact keys, how is finished work dated, what does reading
the folder on every branch cost, and does `completed/` count towards the 2,000-file limit?

**Method.** Measured on 2026-12-23 against a clone of [Backlog.md](https://github.com/MrLesk/Backlog.md) itself
(1,845 commits, 40 remote branches), with its source read for how it writes files. Only one repository, and its
authors are the tool's authors, so it uses more of the format than most will. GitHub's API was not called:
the request counts below are worked out, not timed.

## Keys

1,122 task files in `tasks/`, `completed/`, `archive/tasks/` and `drafts/`; three have no front matter. The
largest is 44 KB.

| Keys | Files |
| --- | --- |
| `id`, `title`, `status`, `created_date`, `labels`, `assignee`, `dependencies` | almost all |
| `updated_date` | 1,014 |
| `ordinal`, `references`, `modified_files`, `type`, `priority` | 400 to 650 |
| `field_updated_at`, `parent_task_id`, `workflow_history` | 110 to 160 |
| `reporter`, `milestone`, `documentation`, `completed_date` | under 40 |

- All 1,050 ids in `tasks/` and `completed/` fit the form in the spec's §4, and none is repeated. One
  of the 1,051 files there has no front matter: a test case for the health panel.
- Status case and quoting vary (`To do`, `"Done"`), so match it without case, after parsing the YAML. A status
  outside the team's list exists (`Won't Do`, in `archive/` only).
- Dates come in three shapes: `YYYY-MM-DD`, `YYYY-MM-DD HH:mm` and ISO 8601 with `Z`. Read the first two as UTC.
- Assignees include names we do not know (`@alex-agent`, `@antigravity`, `@gpt-5.5-xhigh`) and both cases of
  known ones. Match without case; map `gpt-*` with `codex` to `agent.openai`; an unknown name stays
  `person.<name>`, made safe for a path (dots become `-`).
- The YAML library the project already has (`yaml`) is enough, with its default limit on aliases.
- The folder may be `backlog/`, `.backlog/` or named by `backlog_directory` in the root `backlog.config.yml`.
  `statuses`, `default_status` and `task_prefix` come from the config.

- **Found in review of the parser:** 21 of the 1,051 files have `assignee: @name` or `reporter: @name` without
  quotes, which is not valid YAML. Backlog.md has written them, so a reader must quote the name and try again.
  The spike matched keys as text and so did not notice.

## Branch names: the spec is wrong here

26 of the 40 branches are named `tasks/back-860-…`. None of our branch types is `tasks`, so "branches are
matched as usual" would match none of them. For a project read from a task folder, `tasks/<id>-<slug>` must
count, and the id may be dotted (`tasks/back-834.3-…`).

## Dating finished work

998 finished tasks. The best date each file holds:

| Source | Files |
| --- | --- |
| a `Done` entry in `workflow_history` | 115 |
| `completed_date` | 6 |
| only `updated_date` | 844 |
| none | 33 |

`updated_date` against the commit that made the task done, in a sample of 100: 61 the same day, 15 within two
days, 19 further out, 5 not comparable. It is good enough if marked approximate, and no more.

The spec's middle step, the commit that gave the task its status, costs too much for history: 1,081 of main's
1,575 commits touch `backlog/`. So:

- **First sync:** `workflow_history`, else `completed_date`, else `updated_date` (approximate), else no date.
  No pull request is attached.
- **Every later sync:** a task that has become done since the last one is dated, and given its pull request, by
  the commit in the walk we already make.
- In `workflow_history`, entries are also added for ticked checkboxes, so take the first entry of the latest
  unbroken run of the done status, not the last entry.

## Cost of branches

Comparing a branch's folder with main's **tip** is the wrong test: eight branches sampled each changed 1 to 31
files themselves, but differed from main in 422 to 435, because main has moved on. Differences must be taken from
the merge base.

- The refs query we make already takes one `object(expression:)` per watched path. Add the folder: where its
  tree id equals main's, the branch costs nothing.
- Otherwise one REST compare (`main...branch`) gives the files the branch changed, from the merge base. It lists
  at most 300 files; past that, say on the health panel that the branch was not read in full.
- Read only the active branches, as now. Here one branch of 40 had a commit in the last 14 days.

First sync of main: one tree query for the folder, then 1,051 blobs, which `fetchBlobs` asks for 25 at a time:
43 requests, 5.6 MB. Later syncs ask only for new blob ids. The 43 requests want timing against the function's
time limit when built.

## The 2,000-file limit

`completed/` counts: it is 755 of the 1,051 files read, and it only grows. Read `tasks/` first, then
`completed/` from the highest id down, and say on the health panel how many older ones were left out. `archive/`
and `drafts/` are not read and do not count.

## Verdict

Build it. Change three things in the design first: accept `tasks/` branches, date history from the files rather
than from commits, and take a branch's changes from the merge base.
