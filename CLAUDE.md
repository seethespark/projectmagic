@AGENTS.md

## Project Magic

This repository is tracked by [Project Magic](https://www.projectmagic.work). It reads `backlog.md`
(work to do), `bugs.md` (bugs, same format), `.projectmagic.yml` (settings, all optional), branches
and pull requests to show the project's state. Keep to these conventions so it reads them correctly.
The full version is [specs/conventions.md](https://github.com/seethespark/projectmagic/blob/main/specs/conventions.md); the settings are in
[spec.md §4](https://github.com/seethespark/projectmagic/blob/main/spec.md).

- **An item is a `###` heading starting with a unique id**, such as `### PR12 Invoices as PDF`.
  Never reuse an id, even after the item ships. Bugs use the id prefix in `bug_prefix`.
- **The line under the heading is the meta line**: `**Status:** todo · **Size:** S`, with more
  `**Key:** value` pairs joined by ` · `. Status is `todo`, `in progress`, `blocked`, `in review`,
  `built` (merged, waiting on a person's check) or `done`. `**Waiting:**` says what a blocked or
  built item waits on. Keep the meta line current.
- **`**For:**` says who an item is for**: `person`, `person.<github-login>`, `agent` or
  `agent.<maker>.<family>` (Claude Opus is `agent.claude.opus`). Work only on items for you, for a
  path above you, or for no one.
- **`<repo>:<id>` points at another repository's item** in the same Project Magic tenant (the repo
  as in `/p/<repo>`): `Epic: person-service:EP1` joins that repository's epic, `Waiting: plinth:PL4`
  waits on that item (shown blocked until it is done), and `Backlog: plinth:PL4` in a PR body names
  it.
- **Project Magic edits `backlog.md` and `bugs.md` on the main branch**, as people use it, so your
  branch's copy goes stale. Before you read the backlog to pick an item, or change any item
  (status, meta line, new item), run `git fetch` and merge `origin/main` into your branch, and do
  it again before you push or open a PR. Change only the items you work on, so the merge is clean.
- **To start an item**, set `Status: in progress` and `**Branch:**` in your first commit, and push
  the branch straight away. Name branches `<type>/<id>-<slug>` (`feat`, `fix`, `spike`, `spec`,
  `chore` or `docs`), such as `feat/pr12-invoices-pdf`.
- **Every PR body includes `Backlog: <ids>`.** A PR that fixes a bug also says `Bug: production`,
  `Bug: preview` or `Bug: development`.
- **A person's comment for you is in the item**, under `#### Comments`, and the item has
  `**Comment:** <date>` (it is also posted on the item's open PR). Read the comments before you go
  on with the item, act on them, then remove `Comment:`. To reply, add a paragraph under
  `#### Comments` starting `**agent.<maker>.<family>, <date>:**`, set `**Reply:** <date>`, and
  set `**For:**` to the person whose comment you answer; the person removes `Reply:` once they
  have read it.
- **Remove an item from the backlog when it ships.** Its completion is read from git history.
- **Never use the branch name `projectmagic`.** It is reserved for Project Magic's own edits.
