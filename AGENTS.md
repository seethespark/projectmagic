@standards.md

# Project Magic: agent rules

The shared standards above apply. This file adds only what is particular to this repo; anything here that
departs from them is backed by a decision in `PROGRESS.md`.

## Orientation

- `intent.md` is the person's brief. Never edit it.
- `spec.md` decides the design. Read the relevant section before changing anything, and change it in the
  same pull request as the behaviour it describes.
- `PROGRESS.md` holds the plan table and the decisions log. `epics.md` lists the epics.
- `graph.md` lists the interfaces this repo shares with others.
- `specs/conventions.md` is the backlog format, which Project Magic reads in every repo, this one included.

## Commands

```bash
make dev        # run locally
make test       # unit and database tests, type check and lint
make test-e2e   # Playwright, against a production build
make lint
make generate   # regenerate SvelteKit's types, the golden parses and the routes snapshot
make migrate    # apply migrations/ to DATABASE_URL
make seed       # a demo team, people and projects in a local database
make standards  # refresh standards.md (pin with V=v0.1.0)
```

The database tests run when `TEST_DATABASE_URL` names a Postgres 18 server they may wipe, as a role that can create
databases; each test file makes its own database (`src/lib/server/test-database.ts`).

## Rules for this repo

- **Work in your own git worktree.** Another agent works in the main checkout and resets it.
- **Keep the core pure.** `src/lib/core/` has no I/O and is tested without a network; `src/lib/server/` is
  the shell around it (`spec.md` §2).
- **Every route is in `src/lib/server/routes.ts`**, with a snapshot test, and every permission is decided by
  `can()` in `src/lib/core/access.ts`. A route without a rule is a 500, never open.
- **Degrade, don't fail.** Migrations run after a merge, so code that needs a new table or column catches
  `42P01` and `42703` and turns the feature off until then (`spec.md` §2).
- **Customers see "team", never "tenant".** The code and the specs say tenant.
- **Every feature section of `spec.md` ends with `**Threats (STRIDE).**`** (standards.md §3): spoofing,
  tampering, repudiation, information disclosure, denial of service and elevation of privilege, each checked
  against the code. A finding is filed in `bugs.md`.
- **Before its STRIDE, a feature section names its `**Success signal (PM97).**`**: the event or count that shows it worked. A new
  event is declared in `src/lib/core/events.ts`, sent with `countEvent`, and reaches the Insights API.
- **Words come from `messages/en-GB.json`, errors are registered codes** (`spec.md` §12.1): a new error is a
  code in `src/lib/core/problem.ts` with its message, and a component shows `m.<id>()` or `say(problem)`,
  never a literal.
- **Help ships with the feature.** A change to what people see or do changes its page in `help/` in the same pull
  request, and a new screen gets its line in `HELP_FOR` (`src/lib/core/help.ts`; `spec.md` §19.1).
- **When an item is built,** the pull request's last commit sets its meta line to `built`, with
  `**Waiting:** Nick's check`, `**For:** person`, `**Branch:**` and `**Change:**`.

## Project Magic

This repository is tracked by [Project Magic](https://www.projectmagic.work). It reads `backlog.md`
(work to do), `bugs.md` (bugs, same format), `.projectmagic.yml` (settings, all optional), branches
and pull requests to show the project's state. Keep to these conventions so it reads them correctly.
The full version is [specs/conventions.md](https://github.com/seethespark/projectmagic/blob/main/specs/conventions.md); the settings are in
[spec.md §4](https://github.com/seethespark/projectmagic/blob/main/spec.md).

- **An item is a `###` heading starting with a unique id**, such as `### PM12 Invoices as PDF`.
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
  `chore` or `docs`), such as `feat/pm12-invoices-pdf`.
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
