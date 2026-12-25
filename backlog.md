# Backlog

**What is not built and not yet planned.** `spec.md` describes v0.1, and `PROGRESS.md` holds its
build plan. Items here come after v0.1. They are written to `specs/conventions.md`, so Project
Magic can read its own backlog.

## After v0.1

### PM86 The standard's repo files, Makefile targets and gitleaks
**Status:** done · **Size:** S · **Type:** chore · **Epic:** EP4 · **For:** person · **Branch:** `chore/pm86-standard-files` · **Change:** routine

Standards §2 and §3 *Security*. Project Magic has `README.md`, `spec.md`, `PROGRESS.md`, the backlog files,
`.projectmagic.yml` and `PR-REVIEW.md`. It is missing:
- `standards.md`, pinned with the standards repo's `scripts/standards.sh`;
- `AGENTS.md`, from the standard's template, starting `@standards.md`, with this repo's rules: the worktree
  and branch habits, never `projectmagic` as a branch name, and the pointer to `specs/conventions.md`;
- `CLAUDE.md`, holding only `@AGENTS.md`;
- `graph.md`: what Project Magic provides (the backlog format, the GitHub App, the MCP server, the Insights API
  once PM96 is built) and what it depends on (GitHub, Slack, Postmark, the inference provider, Neon, Vercel),
  and the See The Spark repos it manages.

**Makefile:** add `test-e2e`, `generate`, `seed` (a demo team, projects and people for a local database, which
PM100's journeys also use) and `standards`.

**gitleaks** runs as a pre-commit hook (installed by `make install`) and as a CI job.

**Decisions to record in `PROGRESS.md`,** for Nick to confirm on the PR: Project Magic stays SvelteKit-only,
with no Go API behind it, because it has no other clients and no engine to share. It runs SvelteKit 3, not 2.
Postgres moves from 17 to 18 when Neon offers it for the project.

**Built:** all of the above. `make seed` makes the team `acme-demo` with four people and the `orchard` and
`lantern` projects from the parser's fixtures, stored as a sync stores them, and refuses a database that isn't
on this machine. The pre-commit hook uses gitleaks or its Docker image. The stack decision is in
`PROGRESS.md`, for Nick to confirm. `standards.md` is v0.1.0, the latest release.


### PM87 Write intent.md
**Status:** todo · **Size:** S · **Type:** chore · **Epic:** EP4 · **For:** person.nickwhiteley

Standards §1, stage 1: the problem, the first user and what is out of scope, written by a person. Agents
never edit it. `spec.md` §1 has material to start from.

### PM88 Data design for the standard's data rules
**Status:** done · **Size:** M · **Type:** chore · **Epic:** EP4 · **For:** person.nickwhiteley · **Branch:** `docs/pm88-data-design` · **Change:** routine

Standards §3 *Data* and `features.md` *Identifiers*, *Shadow logs*, *Erasure*. The data design is reviewed by
a person before any migration is written, so this item writes `docs/data-design.md` and nothing else. PM89,
PM90 and PM91 build from it once Nick approves it.

Where things stand: 47 tables. 11 have `created_at` and 1 has `deleted_at`. Code sets `updated_at` on 2.
There are no shadow logs. Keys are integers, 17 of them named `id`. About 30 hard deletes are spread over
13 server files. Some table names are abbreviated (`app_user`, `blob_parse`, `blob_text`, `doc_blob`,
`user_pref`, `ref`, `ref_file`).

The design covers, for every table:
- its full-word name, and its key: a UUIDv7 named after the table (`project_id`), with its foreign keys;
- `created_at`, `deleted_at` and, where the row can change, `updated_at` by trigger;
- its PII classes, what deleting scrubs, and how an account becomes a tombstone;
- its `<table>_log` shadow table, and how the trigger learns the actor (a per-transaction setting, made by the
  one place that opens transactions);
- which tables are logs or caches rather than entities, and why they get no shadow log;
- the API prefix of each id the outside world sees (`prj_…`, Crockford base32), and which of today's ids
  appear in URLs, cookies, Slack button values, GitHub App state and commit trailers, so none breaks.

It also plans the move of live data on Neon: one migration per step, each tried on a Neon branch copied from
production first, and what signs everyone out, if anything.

**Built:** `docs/data-design.md`. Every table is one of four kinds (entity, extension, record, cache), with its
new name, key, PII and log. It also covers where today's ids leave the app, erasure, and the move of live data.
Nick approved it and its eight decisions on 2026-12-18, and decided to rebuild production empty: the old
migrations are deleted and numbering starts at 1 again. The order becomes PM91, PM89, PM90.


### PM89 Timestamps and logical deletes
**Status:** done · **Size:** L · **Type:** chore · **Epic:** EP4 · **For:** person · **Branch:** `chore/pm91-schema-rebuild` · **Change:** customer

Builds PM88's code for logical deletes, after PM91's new baseline has added `created_at`, `deleted_at` and
`updated_at` by a trigger to every table (`docs/data-design.md` §4, §8). Code that sets `updated_at` is
removed. Every hard delete becomes a logical one, every read leaves deleted rows out, and deleting a
person scrubs their PII into a tombstone. Tests show a deleted row stays out of every list and lookup that
used to miss it.

### PM90 Shadow logs and an Audit page
**Status:** in progress · **Size:** M–L · **Type:** chore · **Epic:** EP4 · **For:** agent.claude.opus · **Branch:** `feat/pm90-shadow-logs`

Builds PM88's shadow logs: a `<table>_log` for every entity table, filled by trigger with the actor, the
operation and the row. Erasure scrubs log rows too. The platform admin gains `features.md`'s Audit page: by
table, row, actor and time, metadata only, never a tenant's content. `audit_log` and `edit_log` are folded in
or kept, as PM88 decides.

**Phase 1** (`feat/pm90-shadow-logs`): the logs and their triggers, the actor on every change, erasure through the
logs with its ledger and daily step, and the Audit page. It needs migration 002 (`make migrate`). **Phase 2:** the
owner, runtime, extract and erase roles with their separation test, the extract views and `extract_cursor`. It needs
Nick to make a login for the runtime role and change `DATABASE_URL`, before the app can refuse a stronger one.

### PM91 UUIDv7 keys named after their table, and full-word table names
**Status:** done · **Size:** XL · **Type:** chore · **Epic:** EP4 · **For:** person · **Branch:** `chore/pm91-schema-rebuild` · **Change:** customer

The rebuild (`docs/data-design.md` §8): deletes `migrations/001` to `023` and writes a new baseline from `001`
in the final shape, with PM88's names, UUIDv7 keys, timestamps, `set_updated_at()`, `deleted_at`, partial
unique indexes, non-cascading foreign keys and the cache schema, plus the code that follows. Ids shown
outside the app use the registered prefixes, and only the canonical form parses. Production is rebuilt
empty, so old ids in cookies, emails and Slack fail as expired ones do (§5.3). Migrations are forward-only
again from the baseline on. Comes first of the data items.

### PM92 Error codes and the message catalogue
**Status:** built · **Waiting:** Nick's check · **Size:** M · **Type:** chore · **Epic:** EP4 · **For:** person · **Branch:** `feat/pm92-phase2-codes` · **Change:** customer

Standards §3 *Code* and `features.md` *Errors and language*. Every error that crosses a boundary (form actions,
API routes, the MCP server, Slack replies) gets a registered, dotted, lowercase code with parameters, never
reused. User-facing words come from an en-GB message catalogue, rendered in the reader's locale. Dates, times
and numbers go through `Intl`. A CI check refuses a code without an en-GB message, and a string literal in a
component. This item builds the catalogue, the codes and the check, and moves the server's errors and a
first few components over. PM93 moves the rest.

**Phase 1** (this branch): Paraglide with `messages/en-GB.json`; the code registry and `say()`; the locale from
a cookie or the browser, in `<html lang>`; `ago()` through `Intl`; the lint rule and the CI check; and team
members and invitations moved, with the Members page. **Phase 2:** the rest of the server's errors (about 150
sites in form actions, endpoints and `Result` reasons), and Slack replies.

**Phase 2, built on 2026-12-22:** every error the server answers with is a registered code, Slack's replies
included, and a test refuses a sentence in its place. It finishes `feat/pm92-phase2`, brought onto PM91's schema.


### PM93 Every component's words from the catalogue, and a pseudo-locale pass
**Status:** built · **Waiting:** Nick's check · **Size:** L · **Type:** chore · **Epic:** EP4 · **For:** person · **Branch:** `chore/pm93-attention-words` · **Change:** routine

After PM92. About 90 components still hold their own words. So do the Slack forms and daily message
(`core/slack.ts`), the admin's attention list (`core/ops.ts`), why an item isn't accepted (`core/accept.ts`) and
`STATUS_NOTICE` (`core/tenants.ts`). Move every one into the catalogue, with the CI
check turned on for all of `src/`. Then run one Playwright pass in the `en-XA` pseudo-locale to find
anything still hard-coded. The catalogue and the check say how, so this needs no design work.

### PM94 Settings in the database, not the environment
**Status:** built · **Waiting:** Nick’s check · **Size:** L · **Type:** chore · **Epic:** EP4 · **For:** person · **Branch:** `feat/pm94-database-settings` · **Change:** reviewed

Standards §3 *Code* and `features.md` *Settings in data*. Project Magic reads 24 environment variables. The
standard allows the environment name, the database URL and the settings key. Everything else becomes a
setting: the GitHub App and OAuth values, the webhook, session and token secrets, inference, billing, Slack,
Postmark and the cron secret. Each is declared in code with a kind, a default and message ids, and is
reconciled into the database at boot, insert-only. Each is encrypted with AES-256-GCM under the settings key,
and a secret shows only whether it is set. The running configuration is a snapshot, refreshed every three
minutes, which keeps the last good one on failure. `platform_setting` and `/admin/settings` are the start.
Turning a feature on is refused until its credentials are complete.

Moving the secrets needs Nick at the Vercel and admin end. The PR lists each value to enter and when to
remove its variable.

### PM95 A STRIDE section in every feature spec
**Status:** built · **Waiting:** Nick's check · **Size:** M · **Type:** chore · **Epic:** EP4 · **For:** person · **Branch:** `docs/pm95-stride` · **Change:** routine

Standards §3 *Security*. Only Slack's sections (§11.2b, §11.2c) have one. Write one for every feature section
of `spec.md` and `specs/tenants.md`, checked against the code as it is. File what it finds as bugs. Add the
section to `specs/conventions.md`'s list of what a feature spec holds, so new features come with one.

**Built:** a STRIDE section at the end of each feature section of `spec.md`: sync, views, editing, sign-in,
roles, inference and Ask, delivery, tenants, feedback and observability. §11.2b and §11.2c had theirs.
Each was checked against the code, and six findings are filed as BUG15 to BUG20. `AGENTS.md` now asks every
new feature section for one.


### PM96 The Insights API
**Status:** built · **Waiting:** Nick's check · **Size:** L · **Type:** feature · **Epic:** EP4 · **For:** person · **Branch:** `feat/pm96-insights-api` · **Change:** reviewed

Standards §6. A read-only `/insights/v1/` with `feedback`, `errors`, `events`, `jobs` and `deploys`, built on
what is already recorded (`feedback`, `error_group`, `event`, `job_run`, `cron_run`, the build in the admin
area). Only counts and metadata cross it: pseudonymous user ids, free text redacted, groups under 5
suppressed. Every call is audited. Access is a service-account token holding `insights.read` and nothing else,
one per agent, made by a platform admin and expiring after 90 days. Vercel's deploys and platform errors are
fed in so they cross the same boundary. A weekly triage agent that reads it and files bugs comes after, as its
own item.

### PM97 A success signal for every feature
**Status:** built · **Waiting:** Nick's check · **Size:** M · **Type:** chore · **Epic:** EP4 · **For:** person · **Branch:** `feat/pm96-insights-api` · **Change:** reviewed

Standards §6 and §7. Each feature section of the spec names the event or count that shows it worked: an item
accepted from Slack, a project connected, an edit merged, a digest opened. The feature sends it, and it shows
in PM96's `events`. Add it to the conventions' list of what a feature spec holds.

### PM98 Help pages
**Status:** built · **Waiting:** Nick's check · **Size:** M · **Type:** feature · **Epic:** EP4 · **For:** person · **Branch:** `feat/pm98-help-pages` · **Change:** customer

`features.md` *Help pages*. `/help/*` in Markdown from the repo, for visitors signed in or not, written as
tasks ("Connect a repository", "Accept an item from Slack", "Let someone without GitHub comment"). Each screen
links to its section. The error page shows the error's reference and opens Feedback with it filled in.
Setup guides give the exact values to copy for the GitHub App, Slack and email. From then on, help ships in
the same PR as the feature it describes, and the conventions say so.

### PM99 A communication log for every email
**Status:** built · **Waiting:** Nick's check · **Size:** M · **Type:** chore · **Epic:** EP4 · **For:** person · **Branch:** `feat/pm99-communication-log` · **Change:** reviewed

`features.md` *Email*. Every message is recorded in `communication_log` before it is sent. Each kind is
declared with its category, which sets retention: operational 400 days, internal 90. A kind carrying a
credential, such as a sign-in link, is marked, and its body is never stored. The words come from PM92's
catalogue in the recipient's locale. Slack messages go in the same log. The platform admin's Support page
lists it. With no Postmark token, the sender logs links instead of sending, as now.

### PM100 Playwright for the main journeys
**Status:** built · **Waiting:** Nick's check · **Size:** M–L · **Type:** chore · **Epic:** EP4 · **For:** person · **Branch:** `chore/pm100-journeys` · **Change:** routine

Standards §3 *Testing*. The Playwright suite has four files and stays on signed-out pages. Cover the main
journeys against a production build and a database filled by `make seed` (PM86), with GitHub stood in for as
the walks do now: sign in, make a team, connect a project, add and edit an item, accept it, comment as someone
without GitHub, and the admin's tenant view. CI runs them on every pull request.

### PM85 Epic name scope
**Status:** built · **Size:** S · **Type:** feature · **Epic:** EP3 · **For:** person · **Branch:** `feat/pm85-epic-repo-labels` · **Waiting:** Nick's check · **Change:** customer

Add repo names to epic names in the Add An Item page.
Epic names can appear in multiple repos.  Currently I can't tell if "EP3" relates to this repo or another one as it is badly named. If it said "projectmagic - EP3" I could then tell it is the local epic. 
For review by Opus then assignment to Mistral

**Reviewed by agent.claude.opus on 2026-12-22, ready to build.** Epics from other repositories are already
offered as `<repo>:EP3` (`epicChoices` in `src/lib/server/cross.ts`). This project's own are offered as a bare
`EP3`, which is what is unclear. Only what the field shows changes; what is saved does not:

- **`epicChoices` adds a `label` to every choice**: `<repo> - EP3 <title>`, or `<repo> - EP3` where it has no
  title. The repo is the project's address, `project.param`, for this project (pass it in) and for others.
- **An id that already names a repo is labelled from that repo**: `person-service - EP1`, never
  `projectmagic - person-service:EP1`. `mine` holds these too: `epicsInUse` (`src/lib/server/item-view.ts`) adds
  other repositories' epics that this project's items use, and one stays as it is when its repository is hidden
  from the person or doesn't declare it. Read the id with `parseRef`.
- **The `id` stays as it is**: `EP3` here, `<repo>:EP3` elsewhere. It is what the option puts in the field and in
  `backlog.md`, and writing `projectmagic:EP3` into this project's own file would only be noise.
- **`ItemForm.svelte`** shows the label in the option instead of the title. The new and edit pages both use it.
- **This project's epics stay first**, then the others.
- **Not in this item:** the filters on the List and Board, which list the epics this project's items are in.

Tests first, in `src/lib/server/cross.test.ts`: `EP3` in two repositories gives two choices with different
labels, this project's first with the id `EP3`; an epic with no title; a repository addressed as
`owner--repo`; and an epic in use here from a repository that is hidden, or doesn't declare it. Update the *Epics* paragraph of `spec.md` §13, which describes the field.

**Built:** `epicChoices` gives every choice a `label` — `<repo> - EP3 <title>`, or `<repo> - EP3` without a
title — with the repo read from the id itself where it names one (`parseRef`), this project's address
otherwise; the `id` saved is unchanged and this project's epics stay first. `ItemForm.svelte` shows the
label in the option. All six tests pass, with `npm run check` and `npm run lint`.


### PM84 Slack app manifest
**Status:** built · **Waiting:** Nick's check in Slack · **For:** person · **Epic:** EP3 · **Branch:** `feat/pm84-slack-manifest` · **Size:** S · **Type:** chore · **Change:** customer

PR #163 has instructions for setting up a new Slack app.  THis would be better stored as a repo artefact as a Slack manifest.  Create the manifest which can then be added into Slack. A person can then add the generated keys to settings or env vars.

### PM73 Say "team", not "tenant", to the people who use it
**Status:** done · **Size:** S · **Type:** feature · **Epic:** EP3 · **For:** person · **Branch:** `feat/pm73-team-not-tenant` · **Change:** routine

The first thing a new person is asked to do is "Create a tenant". Say **team** in every sentence, label,
button, page title, email and Slack message that a customer reads: the welcome and sign-in pages, the
user menu, the pages under `/tenant`, and the notices in `src/lib/core/tenants.ts`.

Change words only. Addresses (`/tenant`), code, database names, `specs/tenants.md` and the `/admin`
pages keep `tenant`.

**Done when:** no page outside `/admin` shows the word "tenant", the tests that check the old words are
updated, and `npm run check`, `npm run lint` and `npx vitest --run` pass.

### PM74 A demo project anyone can look at without signing in
**Status:** done · **Size:** M · **Type:** feature · **Epic:** EP3 · **For:** person.nickwhiteley · **Change:** customer

A stranger has to sign in with GitHub, then wait for approval, before seeing anything real. Give them a
read-only project with made-up content, linked from the home page and usable in the launch plan.

To settle in the design: whether it is a real public repository synced like any other, or fixed data;
and how it stays apart from the access rules, so that opening the demo can never open a team's project.
It must show the List, Board, an item, *Waiting on you* and the Plan, with editing visibly off.

**Built** at `/demo`, as fixed data rather than a public repository. The demo's routes take no project
name and import nothing that reaches the database, which a test checks, so the demo can't open a team's
project. The parsers, status rules and pages are the product's own (`spec.md` §9, *The demo*).

### PM75 A shorter home page, with real screenshots
**Status:** done · **Size:** M · **Type:** feature · **Epic:** EP3 · **For:** person.nickwhiteley · **Change:** customer

The home page mostly explains the idea, at length. Say who it is for in the first screen, show the
product with real screenshots (of PM74's demo), and cut or move what a first-time visitor doesn't need,
such as the section for the people who run it.

It also recommends "a GitHub action to merge immediately" where main is protected. There isn't one yet:
take that out until PM71 ships.

**Built:** shorter, with a screenshot of the demo that `make screenshots` retakes. The section for the
people who run it moved to `/about`.

**Sent back by Nick on 2026-12-17**: it showed how tracking software works, which everyone knows, and lost
why Project Magic is different, which is how close the backlog is to the code. "Every branch is read, not
only main" made no sense.

**Rebuilt** around that: the claim beside one commit holding the code and the backlog change together, the
same moments in a tracker and in the repository, why an MCP link to a tracker isn't the same, then what
Project Magic adds, which is reading it all. The overview card stays in the first screen, as Nick
preferred; the board and item pictures are gone, and the founder's words are back.

### PM76 The batch edits switch moves to Settings
**Status:** done · **Size:** S · **Type:** feature · **Epic:** EP3 · **For:** person · **Branch:** `feat/pm76-batch-switch-settings` · **Change:** routine

"Batch edits are available" takes a bar on every project page, even with nothing to save. Move the
on/off switch to `/settings`, with a sentence on what it does, and show the bar in
`src/routes/p/[repo]/+layout.svelte` only when there are unsaved edits. How edits are held and saved
doesn't change.

**Done when:** with no unsaved edits there is no bar; with some, the bar and its buttons work as now; the
switch works from Settings, with and without JavaScript; and the checks pass.

### PM77 The List stops saying "the backlog" under every row
**Status:** done · **Size:** S · **Type:** feature · **Epic:** EP3 · **For:** person · **Branch:** `feat/pm77-list-source-line` · **Change:** routine

The line under a row says where its status came from. "the backlog" is the usual answer, so it says
nothing. Leave it out of List rows and Board cards when it is exactly that, and keep every other source
(a branch, a pull request, plan tasks) and everything else on that line. The item page still says it.
A row with nothing else to say has no empty line. See `src/lib/components/ItemRow.svelte`.

### PM78 Walk the whole new-user journey and the pages not yet looked at
**Status:** built · **Waiting:** Nick's check of the items it added and their order · **Size:** S · **Type:** chore · **Epic:** EP3 · **For:** agent.claude.opus

The review on 2026-12-16 that produced this epic looked at the Overview, List, Board, an item and the
add form on a desktop. Still to look at, adding what is found to this epic:

- sign up, create a team, connect GitHub, the first sync and the starter pull request, as a new person;
- what each page says when it is empty;
- phone width;
- the Epics, Plan, Delivery, Docs, Activity and Ask pages.

**Walked on 2026-12-17**, at 1280px and 390px, on a throwaway database with a stand-in for GitHub: sign-in,
waiting for approval, connecting, the starter pull request, the first sync and a first item, then every
page of a new, an empty and a busy project. Every step works. **Found**, most important to a new person
first: PM79, BUG11, BUG9, BUG10, BUG12 and PM81, and PM80 before launch. BUG1, BUG2 and BUG5 are still there.

Not looked at: an answer from Ask, as no model was connected; joining by invitation; a real GitHub.

### PM79 A new project says what to do first
**Status:** done · **Size:** M · **Type:** feature · **Epic:** EP3 · **For:** agent.claude.opus

Found by PM78. After connecting, the List is where a new person first meets the product, and it is a dead
end: a closed "Preamble" and "Drag a row onto another", with no rows. Other empty pages are no better:

- **List:** say that the backlog is empty and offer *Add the first item*, with what to tell an agent
  instead. Leave out the Preamble and the drag hint until there are items.
- **Board:** the same, in place of six columns of 0 and a paragraph about dragging.
- **Overview card:** "done 0 in 14 days" and "No branches with work on them" for a project with no items.
  Say that it is set up, and link to adding one.
- **Delivery:** two blank charts, dashes and "0 of 0 deploys". With nothing stored it says deliveries are
  read "after the PM9 migration has been run", which only we understand. Say what will appear and when.

**Done when:** a project fresh from the starter pull request has one clear next step on the Overview, List
and Board, and no empty chart.

**Built:** as above, with one addition. A `backlog.md` whose headings have no ids used to look empty, as
the List hid them; now it says how many there are and why, and shows them. A project whose items have all
shipped says "Nothing left in the backlog". Checked in a browser on desktop and phone with a stand-in for GitHub.

### PM80 Open sign-up before launch
**Status:** todo · **Size:** S · **Type:** chore · **Epic:** EP3 · **For:** person.nickwhiteley

**Decided by Nick on 2026-12-17:** new teams won't need approval at launch, so there will be no
approvals to tell people about. Reaching people for other reasons is PM82.

No code is needed: on `/admin/settings`, set Sign-up to `open`. The home, sign-in and welcome pages then change
their wording by themselves. When it is switched:

- **Approve the teams already waiting**, on `/admin/tenants`: the setting only affects new ones.
- **Check the default tier's limits** on `/admin/tiers`, since anyone can then make a team. The home page
  promises 3 members and 3 projects, and a fresh database has no limit on either.

### PM82 Ask for an email address, and offer Slack, at sign-up
**Status:** done · **Size:** M · **Type:** feature · **Epic:** EP3 · **For:** agent.claude.opus · **Branch:** `feat/pm82-ask-email` · **Change:** customer

Raised by Nick on 2026-12-17: Project Magic can't reach anyone outside its own pages. A GitHub
sign-in gives no email address, and a team's Slack digest is set up by hand in its settings. Anyone who
signs up before this is built can only be asked when they next come back, so it belongs before launch.

**What it would be for:** something is built or blocked and waits on you; your GitHub sign-in has expired and
your edits are held; a project has stopped syncing; you are invited to a team. Not marketing.

**Agreed with Nick on 2026-12-17:** giving an address is optional, and PM44 is built before launch too.

The rest is proposed:

- **Email, for each person, on the Welcome page.** Optional, saying what it is for, and changeable in
  *Settings*. Ask for it rather than add GitHub's *Email addresses* permission, which makes everyone
  authorise the App again. People who join a team by invitation or GitHub access skip Welcome, so ask
  them on their first visit.
- **Slack, for the team, once GitHub is connected**, when there is something to send. Today that means making
  a Slack app and pasting a webhook, which is too much for sign-up. PM43's *Add to Slack* makes it a click,
  so until then only link to the setting.
- **Confirm an address before sending to it**, which needs PM44's email sender. PM44 then uses these
  addresses.
- **The privacy policy changes**, and deleting an account deletes its address. An address is never written
  to a repository.

Built: creating a team has an optional email field. Everyone else, people invited to a team and those already
here included, is asked once on the Overview, when there is a project to write about, and *No thanks* is
remembered. An address waiting for its link to be opened is said on the Overview. Team admins are pointed to
the Slack digest. It needs migration 020 (`make migrate`). Only the daily email is sent so far: the other
reasons above are PM83.

### PM83 Tell people when something needs them, not only what waits
**Status:** done · **Size:** M · **Type:** feature · **Epic:** EP3 · **For:** agent.claude.opus · **Branch:** `feat/pm83-email-problems` · **Change:** customer

Follows PM44 and PM82, and proposed by Claude from PM82's list. The daily email says what is built or
blocked. It doesn't yet say:

- **Your GitHub sign-in has expired**, and your edits are held until you sign in again.
- **A project has stopped syncing**, to the team's admins.
- **You are invited to a team.** Invitations are by GitHub login, so this reaches only people who already
  gave an address; others still need the link sent to them.

The first two could be lines in the daily email, sent even when nothing else waits. Settings and the privacy
policy say the address is for the daily email only, so change both if the invitation is its own email.

Built: all three are in the daily email, above the items, under "needs you", and it is sent for them alone.
A sync failure is mentioned only after six hours, to the team's admins, with the rest of the team's Health
list. An invitation is mentioned once (twice if made overnight), and can take a day: the inviter still gets a link to send. The
address is still used only for the daily email, so the privacy policy doesn't change.

### PM44 Email digest
**Status:** built · **Waiting:** Postmark set up, then Nick's check · **Size:** M · **Type:** feature · **Epic:** EP3 · **For:** agent.claude.opus · **Branch:** `feat/pm44-email` · **Change:** customer

Follows PM39, for people who don't use Slack. Project Magic doesn't know anyone's email address
today: PM82 asks for it. **Agreed with Nick on 2026-12-17** to build it before launch, as PM82 can't
confirm an address, or send anything to it, without a sender.

**The provider is Postmark**, which Nick already uses for other applications (2026-12-17). It needs a server
of its own there, projectmagic.work verified as a sender (DKIM and Return-Path records), the server's token
in Vercel, and an unsubscribe link. Same content as PM39's digest.

**Agreed with Nick on 2026-12-17:** it comes from `notifications@projectmagic.work`, takes no replies for now,
and points people to Feedback.

Built: *Settings → Daily email* takes an address, sends a link to confirm it, and turns the email off or
removes the address. The daily cron then sends what waits on a person in every project that person can
open, across their teams, only when something waits. Each email has a link to stop it. PM82 asks for the
address at sign-up. The privacy policy names Postmark. Until `POSTMARK_SERVER_TOKEN` is set, none of it
shows. It needs migration 019 (`make migrate`).

### PM81 Plain words on the pages a new person meets
**Status:** built · **Size:** S · **Type:** feature · **Epic:** EP3 · **For:** person · **Branch:** `feat/pm81-plain-words` · **Waiting:** Nick's check · **Change:** customer

Found by PM78. Change words only, except for the address:

- **Delivery:** "The founder queue" to "Waiting on a person"; the Overview card's "in the queue" to match.
- **Audit:** actions read `tenant.created` on `tenant:1`, with raw JSON. Say "Created the team".
- **Create a team** asks for an address that "cannot be changed later", but no page's address uses it: it
  is only typed to confirm deleting the team. Stop asking, and make it from the name.
- `slugify` in `src/lib/core/tenants.ts` turns "Ana's Bakery" into `ana-s-bakery`: drop apostrophes first,
  both ' and ’.
- **Epics**, when empty, explains `### EP1 Title` before what an epic is for.

**Built:** all five, with `spec.md` and `help/connect-a-repository.md` updated in the same pull request.
`npm run check`, `npm run lint` and `npx vitest --run` pass.

### PM22 Make the item form explain itself, and add Type
**Status:** done · **Size:** S · **Type:** feature · **Epic:** EP3 · **For:** person · **Branch:** `feat/pm22-form-hints-type` · **Change:** routine

Raised by Nick on 2026-10-15: the add item screen has no **Type**, and **Job** and **Plan tasks**
don't say what they are.

- **Type**: a select with `feature`, `bug` and `chore`, written as `**Type:**` on the meta line.
  The conventions already accept it; the form just never offered it. PM2 builds on it.
- **Job**: the area of the product an item belongs to, written as a trailing ` — WORD` on the
  heading (`### OR12 Invoices as PDF — MONEY`) and filterable on the List. Rename the field
  **Area**, with a hint under it: "The part of the product this belongs to, such as MONEY. It is
  shown after the title."
- **Plan tasks**: the `PROGRESS.md` task numbers that build the item, written as `**Plan:**`.
  Add a hint ("Which tasks in the plan build this, such as 3.4") and hide the field when the
  project has no plan.
- **A one-line hint** under every field that isn't obvious, in the same words as
  `specs/conventions.md`.
- **On the cut line** (★): add a hint, proposed as "Needed for the next release."

**Decided by Nick:** rename Job to **Area** everywhere people see it (tag, filter, form). The way it is
written in the file, a trailing ` — WORD`, doesn't change.

### PM72 Read the acceptance setting and each item's kind of change
**Status:** done · **Size:** S · **Type:** feature · **Epic:** EP3 · **For:** person · **Change:** routine

The first step of PM68, split out because it only reads and shows two values. Nothing is accepted by
this item: no button, no edit and no change to how a status is worked out.

**1. A setting, `accept`, in `.projectmagic.yml`.** One of `none`, `internal` or `all`; the default is
`none`. Follow `stall_hours` in `src/lib/core/config.ts`: the type, the default, the list of known
keys and the check, where a bad value falls back to the default with a warning. Add it to the
commented example in `src/lib/core/scaffold.ts` in the same way.

**2. A key on the item's meta line, `Change`.** One of:

- `customer`: customers will notice it;
- `reviewed`: internal, but a person must approve the pull request: design, sign-in, permissions,
  billing or migrations;
- `routine`: any other internal change.

Follow `Found` in `src/lib/core/meta.ts` and `src/lib/core/state.ts`. **A missing or unknown value
counts as `customer`**, so a mistake never skips a person's check. Keep what was written, and list an
unknown value in the project's health panel as other bad values are. Show the value on the item page,
and say there when it is assumed.

**3. Documents.** Add the setting to `spec.md` §4 and `README.md`, and the key to the table in
`spec.md` §5.1 and to `specs/conventions.md`.

**Done when:**

- [ ] Unit tests cover each value, a missing one and a bad one, for the setting and the key.
- [ ] A backlog with no `Change` keys gives the same statuses as before; the golden tests still pass.
- [ ] `npm run check`, `npm run lint` and `npx vitest --run` pass.

Stop and comment on the item, rather than deciding, if something here doesn't fit the code.

### PM68 Acceptance rules: accept built items in bulk or automatically
**Status:** built · **Waiting:** Nick's check, and migration 017 run in production · **Size:** M · **Type:** feature · **Epic:** EP3 · **For:** person.nickwhiteley · **Change:** customer

Raised by Nick on 2026-12-16. Agents finish items faster than one person can accept them. Nick
already clears the queue by asking an agent in chat, and what he asks for depends on the stage:

- **Rapid early development, before release**: mark every built item as done.
- **Later stages**: mark every built item that isn't customer-facing as done. Customer-facing
  changes still wait for a person.

Put that in the tool, so it is repeatable, shared by the team and recorded. PM72 is the first step:
it reads the setting and the item's kind of change. This item is what acts on them. Proposed:

- **A policy in `.projectmagic.yml`**, such as `accept: none`, `internal` or `all`. The default is
  `none`, which is today's behaviour. `all` and `internal` are the two stages above.
- **Accept in bulk first.** A button on *Waiting on you* lists the built items the policy covers; a
  person can untick any, then accepts the rest as one commit. Automatic acceptance comes second,
  as a separate switch, using the same rules.
- **Say what kind of change it is** on the item, with a new meta key that agents set. There are two
  kinds of internal change (Nick, 2026-12-16):
  - **customer-facing**: a person accepts it once it is built. An item that doesn't say counts as
    this, so a missing key never skips a person's check.
  - **internal, reviewed**: design items, and changes to sign-in, permissions, billing or
    migrations. A person approves it on GitHub before it merges, so it needs no second check to be
    marked done.
  - **internal, routine**: everything else. It needs no approval from a person at either point.
- **`internal` covers both internal kinds.** For a reviewed item, Project Magic checks that the
  approval happened; without it, the item keeps waiting and says why. GitHub enforces the approval
  itself, through branch protection.
- **The policy is read from main**, never from a branch, so an agent can't loosen the rule that
  judges its own work in the same pull request.
- **Evidence for automatic acceptance** (PM39): the item's pull request is merged and its CI
  passed. Missing evidence leaves the item waiting.
- **Every acceptance is recorded**: who or which rule accepted the item, and when. A production bug
  traced to an item accepted by a rule names the rule.

Decided with Nick on 2026-12-16:

- **What counts as approval**: an approving review on GitHub, by default. A project setting lets the
  merge count instead, for a project with one person, since GitHub doesn't let an author approve
  their own pull request. The setting is weaker: an agent using that person's account could merge too.
- **Under `all`, an item waiting on something specific still waits**, such as a lawyer's read. Only
  items waiting on a routine check are covered.

**Built** (`spec.md` §10.1a): `accept` with `accept_approval` and `accept_auto`, both new; the bulk page
at `/p/{repo}/accept`, linked from the overview card; automatic acceptance, off by default, written as the
App; and the rule recorded on each acceptance and named on Delivery beside a production bug that leads
back to it. This repository's own setting is still `none`.

### PM71 Edits land without a wait in repositories with branch protection
**Status:** built · **Waiting:** Nick's check on an organisation's repository · **Size:** M · **Type:** feature · **For:** agent.claude.opus · **Change:** customer

Raised by Nick on 2026-12-16. Where main needs a review or a status check, GitHub refuses the merge
of the `projectmagic` pull request (`spec.md` §10.2), so edits sit as pending and main's backlog goes
stale. The home page recommends a GitHub Action that merges straight away, but there isn't one to
use. It matters more once people without GitHub accounts edit (PM70), as they can't merge by hand.

Proposed: publish a GitHub Action that a repository adds as a workflow, and offer it in the pull
request that sets a repository up. It approves and merges a pull request only when all of these hold:

- **It comes from the `projectmagic` branch of the same repository**, never a fork. The branch name
  alone proves nothing, since anyone who can push can use it, so the files are what is trusted.
- **It changes only the backlog, bugs, epics and plan files.** Documents, `AGENTS.md`, `CLAUDE.md`,
  workflows and `.projectmagic.yml`, which holds the acceptance policy (PM68), wait for a review.
- **The workflow runs from main's copy** and never checks out or runs the pull request's code, so a
  pull request can't change the rules it is judged by.

**Settled by a spike on 2026-12-16** (`spikes/0.4-branch-protection/RESULT.md`). The proposal above works,
but needs a repository-wide setting that weakens reviews. The **Project Magic App can do it itself**,
with no workflow. Recommended:

- **The App approves, then the person's merge goes ahead.** When GitHub refuses the merge for want of a
  review, Project Magic checks the pull request by the rules above and approves the commit it checked.
  This works on older branch protection, with the App's present permissions, and required checks must
  still pass.
- **Off until an admin of the repository turns it on**, because it answers a review the team asked for.
  Keep the switch out of the files an edit can change.
- **The ruleset bypass is the second choice**, for a team whose required checks never run on these pull
  requests or whose code owners must review. The team adds the App to the bypass list; the App merges.
- **Leave the Action out.**
- **The rules, which replace GitHub's review** (`RESULT.md`, "The rules the build needs"; `decide.mjs`):
  the person may edit the project; only the files named by `.projectmagic.yml` **on the default branch**
  changed, not a fixed list; and Project Magic wrote **every** commit on the pull request, from
  `edit_log.commit_oid`. Record its merges of main into the branch too, which aren't logged today.
- **Never leave an approval behind.** If the merge is refused after the App approves, dismiss the
  approval: otherwise it counts for whatever is pushed next.
- **Clear the pending notice** when the pull request was merged or closed on GitHub: only Project
  Magic's own merge clears it today.
- Correct what the home page says (PM75), and test on an organisation's repository.

**Built** as recommended (`spec.md` §10.2a): the App approves, then the person's merge goes ahead, also from
the *Merge* button. An admin of the repository turns it on at `/p/{repo}/edits`, linked from the notice
about waiting edits. It needs migration 018; until then it can't be turned on and edits wait as before.

**Not tried on GitHub itself** since the spike: the tests use a stand-in. Still to check for real are an
organisation's repository, a ruleset rather than branch protection, and another person as code owner.
An acceptance made by rule (PM68) is never approved, so on a protected main it
still waits for a person, along with any edit made after it on the same pull request.

### PM70 Members without a GitHub account can edit and reorder the backlog
**Status:** done · **Size:** L · **Type:** feature · **For:** agent.claude.opus · **Branch:** `feat/pm70-editing` · **Change:** customer

Raised by Nick on 2026-12-16. Project managers and business analysts often have no GitHub account,
and they are the people most likely to write items and set their order. Today signing in, being
invited and every edit all need one.

Decided: the GitHub App commits for a member who has no GitHub account, and they can add, edit and
reorder items, not only raise them.

- **Another way to sign in**, and invitations that don't need a GitHub login.
- **Roles set by a tenant admin.** With no GitHub permission to derive a role from, such a member
  has no access to a project until an admin gives it, even under *Access by GitHub*.
- **The App's token makes the commit**, through the same `projectmagic` branch and pull request. The
  commit and the edit log name the person; their email address is never written to the repository.
- **This changes a rule.** `spec.md` §11.2 says Project Magic never writes with the App's token on a
  person's behalf, so it can't grant more than GitHub does. For these members the project role
  becomes the only limit, so a tenant admin turns the feature on, and giving a role is audited.
- **Backlog and bugs files only.** Documents, `AGENTS.md`, `CLAUDE.md` and `.projectmagic.yml` still
  need a GitHub account, since they steer the agents and hold the acceptance policy (PM68).
- **Branch protection still applies.** Where main needs a review, their edits show as pending until
  PM71.

- **Signing in** is with Slack if PM43 is built by then, otherwise by an email link, which needs
  PM44's email sender.
- **They may accept built items** (PM10), as a separate permission from editing.

**Phase 1, built:** a team admin can turn on people without a GitHub account and invite them by email. They
sign in with a link sent to their address, and can look at the projects they are given, but not edit. It needs
migration 021 (`make migrate`). PM43's Slack app isn't built, so signing in is by email.

**Phase 2, built:** as editors they add, edit, reorder, comment on and remove backlog items and bugs. The App
commits with their name. A team admin lets them accept items separately, on *Access*. It needs migration 022.
Two limits: their comments aren't posted on an item's pull requests, and where main needs a review, a pull
request that began with one of their edits waits for a person, because GitHub won't let the App approve its own.

### PM69 Raise an item from Slack
**Status:** done · **Size:** M · **Type:** feature · **For:** person · **Branch:** `feat/pm69-slack-raise` · **Change:** customer

Raised by Nick on 2026-12-16. Follows PM43, whose Slack app it needs, and PM70. Product managers, business
analysts and support raise bugs, chores and ideas, and many of them have no GitHub account. From
Slack, a command or a message's menu opens a short form: project, type, title and detail. It
commits the item to `backlog.md`, or `bugs.md` for a bug, and replies with a link to it.

- **New items go to a triage section**, not into the priority order. A person moves them up.
- **The item names who raised it**, and links to the Slack message it came from.
- **Message text is untrusted**: agents read these files, so the text is stored as a quoted report,
  and triage comes before an agent acts on it.

The commit is made as the person when they have a GitHub account, and by the GitHub App when they
don't (PM70).

**Built:** two Slack shortcuts (global, and a message's menu) open the form; a bug goes to the bugs file and
anything else to a `## Triage` section, `For: person`, with the detail quoted. Needs both shortcuts added in
the Slack app's *Interactivity & Shortcuts* (see the pull request). Not tried against real Slack.

### PM46 In Review gets the Accept button
**Status:** done · **Size:** S · **For:** agent

When an item is "Built" it gets a quick accept botton to mark it as Done.  Some AIs put things "In Review" once they have finished.  I would like the same Accept button when an item is in review as we have then it is built.

Built: an item in review, whether from an open PR or its meta line, gets Accept and Send back on
its page and under *Waiting on you*, and an in review item with a *Waiting* reason is listed
there. Accept marks it done on main, which counts over the open PR. Send back goes to the comment
box: the comment is posted on the item's open PRs, and an item whose meta line says in review
goes back to todo, as built and done items do.

### PM26 Hide Done
**Status:** done · **Size:** S · **For:** person.nickwhiteley

Hide Done items from the List view.

### PM27 Board drag changes status
**Status:** done · **Size:** S–M · **For:** person.nickwhiteley

When i drag an item on the Board view into a different status it should update the status as though I had used the Edit screen.  This is particularly important to move from built to done as they are all done by a person.
Looks like PM11 has similar ideas

Built with PM11, which asked for the same thing. Dropping a card into a column whose status can be set
(todo, blocked, built or done) is the same edit as saving the Edit form with that status. Moving
to `done` clears *Waiting*. Blocked and built ask what the item waits on when it has no reason
yet. In progress and in review can't be dropped into, and the Board says so. Reordering within a
column works as before, and is off while the For filter is on.

### PM17 A new item can 404 after Add, with nothing shown while it saves
**Status:** done · **Waiting:** Nick's check · **Size:** S · **Type:** bug · **For:** person.nickwhiteley

Reported by Nick on 2026-10-15. After **Add** on the add item screen nothing happens on screen for
several seconds, then the browser goes to the new item's page and it says 404. Opening the list
shows the item, so it was added. It happens only some of the time.

**The 404 is a race between the edit's sync and a webhook's.** An add commits to the
`projectmagic` branch, opens a PR and merges it, and each of those sends GitHub webhooks that
start a background sync. Then `edits.edit()` calls `syncNow()`. If a webhook's sync is already
running, `syncNow()` doesn't wait for it: it marks the project to sync again and returns
`'queued'` at once. The action redirects, the item page reads the cache from before the merge,
and the item isn't there yet. Whether a webhook gets in first is down to timing, hence
intermittent. GitHub's API can also return main's old head for a moment after a merge, which
fails the same way.

The fix:

- **After an edit, wait for a sync that includes the merge**: `syncNow()` gains a way to wait
  for the queued run to finish (polling `sync_started_at` until it clears, with a limit of about
  ten seconds), and the sync checks that main's head is the merge commit, retrying once if
  GitHub still returns the old one.
- **The item page doesn't 404 for an item just added**: if the item is missing but `edit_log`
  holds an add of that id in the last minute, show "Being added" and refresh, rather than an
  error.
- **The form shows that it is saving**: `use:enhance` with the button disabled and saying
  *Adding…* (*Saving…* on the edit screen) until the response, like PM13's navigation feedback.
- **A test** for `syncNow()` returning `'queued'` during an edit: the edit still waits until the
  item is in the state.

### PM24 Deleted items show as shipped
**Status:** done · **Waiting:** Nick's check · **Size:** S · **Type:** bug · **For:** person.nickwhiteley

Reported by Nick on 2026-10-15. An item deleted with **Remove → Delete it from the backlog now**
appears on the Done tab, the Board's shipped column and its own page as *shipped*. PM15, PM18
and PM23, all test items, show this way now.

Done detection (spec §7.3) treats every id that leaves main's backlog as shipped, because agents
prune shipped items without marking them done first. Project Magic's own delete looks the same
in the history.

**The fix:** Project Magic knows which removals were its deletes, because `edit_log` holds a
`remove` row for each (PM15 in #35, PM18 in #33 and PM23 in #41). An id whose removal matches one
is *deleted*:

- left off the Done tab's shipped list, the Board's shipped column and the overview's counts,
  and listed in a collapsed *Deleted* list at the bottom of the Done tab;
- its page says "Deleted on 15 Oct by @nickwhiteley", with its last text, not "shipped";
- its id still counts as used, so it is never suggested again.

A removal made outside Project Magic stays shipped, as now. It applies to past deletes too, since
the `edit_log` rows are there. Spec §7.3 and the Done view (§9) say so.

**Decided by Nick on 2026-10-15:** deleted items are listed in a collapsed *Deleted* list at
the bottom of the Done tab. A `dropped` status, for deletes made outside Project Magic, waits
until it is needed.

### PM25 Batch edits: save several changes as one commit
**Status:** done · **Branch:** `feat/pm25-batch-edits` · **Size:** M · **Type:** feature · **For:** person.nickwhiteley

Asked for by Nick on 2026-10-15. Every edit is its own commit, PR and squash merge on GitHub
(§10.2), which takes seconds and adds one commit to main per click. Several small changes in a
row, such as setting a few statuses or reordering the backlog, are slow and fill main with
`Backlog: edit …` commits.

An optional **batch mode**: edits are applied to a working copy of `backlog.md` held by Project
Magic, shown at once in the views as pending, and saved to GitHub together every few minutes or
on request. The save is one commit on the `projectmagic` branch and one PR, merged as today, so
main gets one commit for the batch.

- **A project setting** (`.projectmagic.yml`, next to `auto_merge`) and a per-user choice, off by
  default on (Nick's choice, 2026-10-16), so a project or a person can opt out and save each edit at once.
- **The pending edits are stored in Postgres**, per project, as the item edits themselves (id,
  operation, base `oid`), not as a whole file, so the batch can be replayed on the current
  backlog and a later edit by an agent doesn't conflict with it.
- **Save now** applies the pending edits in order to the current backlog on main in one commit.
  A scheduled save (a cron every few minutes, or after a quiet period) does the same.
- **Conflicts**: an edit whose item has changed on main since it was made is left pending and
  shown, with the others saved.
- **The views** show the pending edits on top of the cached state, marked as unsaved, with a
  count and a *Discard* for each.

**Decided with Nick (2026-10-16):** pending edits are kept in the database, per project (browser
local storage would be per user and invisible to the server and to agents). A batch is saved after
a quiet minute and at most five minutes after the first edit, triggered by page loads and webhooks,
with the page reloading itself when one is due, and the daily cron as the backstop. Built in
spec §10.5.

**Review fixes (2026-10-16):** an edit saved at once is built from main without anyone's pending
edits, so it can't carry them to main or hit a false conflict. A batch logs each edit under its
author, so the PR body, deleted detection and just-added checks see them. A page load saves a due
batch in the background instead of waiting for it. A pending edit can't be discarded while a save holds it.

### PM1 Epics
**Status:** done · **Size:** M · **Type:** feature · **For:** agent · **Epic:** EP1

Group items under an epic (`Epic: EP3`), declared in `backlog.md` or in `epics.md`. The views
are an epic roll-up across its items' statuses, and an epic filter on the Board and List.
`spec.md` §13.

Built for epics declared in `backlog.md` as an `### EP3 Title` item or a `## EP3 Title` section.
The Epics tab lists each epic with a bar by status, its items and the ones that shipped; the List
and the Board filter by epic (`?epic=EP3`); rows and cards show the id; a value that isn't an
epic id is flagged in the health panel. `epics.md` and the form's Epic field are PM28.

**Added by Nick on 2026-10-19**  As a user I do not know what the epic  ID should be so when I enter a name for the epic this should be taken as an implication that a new epic is being created.

Built on 2026-10-19: the Epic field on the add and edit forms takes an id (`EP3`) or a name. A name
that matches an existing epic's title (ignoring case) is that epic; any other name is a new epic,
numbered after the highest in use, declared as `### EP5 Name` in the epics file (made if it isn't
there; the `epics` key must not be `null`) and then written on the item as `Epic: EP5`. That is two
commits, the declaration first. With `auto_merge: false` the declaration waits in the edits PR, and
a second new epic made before it merges would get the same number.
Needs migration 014: `blob_parse`'s kind check never allowed `epics` (PM28), so any sync that found an
`epics.md` failed, which also made saves slow while the page waited for the sync. The admin screen for editing
an epic's description and target is not built.

### PM28 Epics: an `epics.md` file and an Epic field on the item form
**Status:** done · **Size:** S · **Type:** feature · **For:** person.nickwhiteley

What PM1 left out. `spec.md` §13 lets an epic be declared in its own `epics.md`, with a short
description and an optional target, so the sync fetches and caches that file and the Epics tab
shows the description and target. The add and edit forms get an *Epic* field that suggests the
declared epics, so a person can set it without editing the file.

Built: the `epics` key in `.projectmagic.yml` (default `epics.md`, `null` to not read one). Each
`###` or `##` heading `EP3 Title` in it declares an epic, the text under it is the description (as
markdown), and a `**Target:** …` line, or a `Target` key on a meta line, is the target. The sync
reads it from `main` only, and the Epics tab shows both. An epic declared in both files takes its
title from `backlog.md` and its description and target from `epics.md`; one declared only in
`epics.md` still appears. The add and edit forms have an *Epic* field with the declared epics as
suggestions; it accepts `EP` and a number, and clearing it removes the key.

### PM6 Edit `PROGRESS.md` status cells and docs
**Status:** done · **Size:** M · **Type:** feature · **For:** person.nickwhiteley

The item was a title only; this is what I took it to mean (`spec.md` §13). Say if it should be less
or more.

Built:

- **Plan status cells**: each task on the Plan page has an *Edit* (for editors) with the status
  and a note. It rewrites only that cell in `PROGRESS.md`: a bold word stays bold, the note after
  it stays unless changed, a pipe in a note is escaped, and a number repeated across tables edits
  the current row. If the cell changed on main since the page was shown, it is a conflict.
- **Documents**: a document on main has an *Edit* (`/p/<repo>/edit-doc/<path>`) with its text in a
  box, saved whole, as one commit. Only the project's `docs` files, at most 1 MB; files with
  Windows line endings keep them. A change on main since it was opened is a conflict, offering
  your text over the new version.
- Both go through the same path as backlog edits (the `projectmagic` branch, merged at once, the
  edit log, the pending-PR rules).
- **Not built**: a document editor with a preview, and creating or deleting documents or plan
  tasks.

### PM8 Mermaid in rendered docs
**Status:** done · **Size:** S · **Type:** feature · **For:** person.nickwhiteley

Built: a ```mermaid fence is drawn in the browser by Mermaid 11.17.2 with its strict security
level, loaded only on a page that has a diagram. A diagram with an error keeps its source and
says what is wrong. `npm audit` reports two low-severity advisories for Mermaid's KaTeX
dependency; the fix is Mermaid 12.2.0, released on 2026-10-13, which is worth taking once it has
aged.

### PM20 Tenants: one Project Magic for many teams
**Status:** done · **Size:** L · **Type:** feature · **For:** person.nickwhiteley

**Specced:** `specs/tenants.md` (2026-10-16). Four phases, one PR each: the tenant model and
scoping; sign-up and installations; members and access; tiers, quotas and billing. Nick answered
its questions on 2026-10-16 (its §15).

**Phase 1 (the tenant model and scoping) is merged** (#61); phase 2 (sign-up, installation claims and the admin screens) is merged (#62); phase 3 (members and access, with PM7) is merged (#63); phase 4 (tiers, quotas and billing) is built on `feat/pm20-tiers-billing`, so all four phases are in. See `specs/tenants.md` §14
for what each phase settled. 

**PM7 is folded in** as phase 3: invitations, the member list per project, changing a role and
disabling a user. PM7 asked whether full RBAC should come first, whether roles come from GitHub or
Project Magic, and whether plinth helps: fixed roles, not RBAC (§6.4); project roles from GitHub
permissions by default, managed in Project Magic as an option (§6.1, §6.2); plinth's designs, not its
code (§10).

Anyone could set up Project Magic for their own organisation and invite their colleagues,
without deploying their own copy. Today each deployment belongs to one person: the GitHub App's
credentials are environment variables, and every installation's repositories belong to it.

There are two ways to do it, and the choice decides most of the work:

- **One public GitHub App that any organisation installs.** Each installation becomes an
  organisation in Project Magic. Projects are already keyed by `installation_id`, so this mostly
  adds an `organisation` table, ties memberships and projects to it, and scopes every query and
  `can()` check to the signed-in user's organisations. No secrets are stored per organisation.
- **Each organisation registers its own GitHub App** and its id, private key and webhook secret
  are stored in the database, encrypted. More isolation, but every organisation does the App
  set-up from the README, and the app has to route webhooks and sign tokens per organisation.

The first draft put PM7's invitations before it. The spec reverses that: tenants come first, and
invitations are its phase 3.

**Questions for Nick:**

- **Hosted or self-hosted?** Is this a service you run for other people, or a self-hosted copy
  that serves several organisations? A hosted service brings billing, terms, privacy and support,
  and changes what the README promises ("it runs on your own accounts"). - Both options.  Primary is hosted with the Github login telling us what they have access to. The repo is still open source.
- **One App or one per organisation?** The first is much less work; is there a reason to need
  the second? - One app
- **Can a person belong to more than one organisation?** And who creates one: anyone who signs
  in, or only people you approve? - This would probably work but is not the intended approach.
- **Does single-owner self-hosting stay supported** as it is today? - Yes

Note that Organisation is a Github term so could be confusing particularly as one person could have access to multiple linked Github organisations.  Project Magic should call them tenants. Settings are at tenant level and there are tenant admins as well as Project Magic platform admins (me!).  Tenant signup must support payment as a stub, particularly for tiers with AI model access and large numbers of users.

This feature will need a full admin screen implementation.
Look at plinth for help

### PM34 Mobile view
**Status:** done · **Size:** S · **For:** person.nickwhiteley

The Project Magic site is cluttered on a mobile/small screen. Can elements be consolidated into lists?  Available projects in a dropdown, hide Activity so Overview, search, ask all appear next to the logo. Hide batch edits botton. List, Board, Plan, Done, Delivery, Branches, Docs as a dropdown list. Filters as an expanding list.

Body text box is too narrow (fixed by agent just now but not merged)

---

2026-10-18: This is still a problem, the issues are only visible towards the bottom of a mobile page as there is too much standard stuff at the top of the page.

I can also not see an easy way to go back to the issue list from an item's detail view

Second pass, 2026-10-19: on a phone the project header is smaller (no repository crumb, a 24px name,
a one-line sync), the "Batch edits are available" bar is hidden unless edits are unsaved, the
"in the file's order" hint is hidden, and the view dropdown sits closer, so the list starts higher.
An item's page has an **← All items** link above it, on every screen size. Not checked on a real phone.

Third pass, 2026-10-19: Feedback, the tenant (name or switcher), Tenant, Admin, Settings and Sign
out are in a user menu that opens from the name, on every screen size. The GitHub login and the
Inferred statuses switch are on the Settings page, not in the menu. On a phone
the view dropdown is narrow and shares a row with Filters and the Add buttons (shortened to
"+ item" and "+ bug"), and the drag hint is hidden. Not checked on a real phone.

Fourth pass, 2026-10-19: on a phone the project picker is half width with the user menu to its right,
which frees a line. The List's section headings are 20px, not 26px, and the gaps around the preamble
and between sections are tighter, on every screen size. Not checked on a real phone.

### PM35 Feedback button
**Status:** done

Add feedback smiley face buttons and feedback box like in Bloomprint. Perhaps add to plinth as it is  going to be used by several projects.

### PM33 Auto initialise a repo
**Status:** done · **Size:** M · **For:** person.nickwhiteley

Automatic creation of backlog.md, bug.md and project magic.yml when a new repo is added to the app.

Decided with Nick on 2026-10-17: the files are `backlog.md`, `bugs.md` and `.projectmagic.yml`. They
are added by a PR from `projectmagic` that is merged at once, and the install docs say so. Existing
files are never touched; a repo with a backlog gets only `.projectmagic.yml`. Every repo selected in
the App is set up, archived ones excepted and forks included. The templates are an empty backlog and
bugs file, and a config of commented-out defaults with `new_id_prefix` set to the repo's initials.
Needs migration 013. Spec §7.3a.

Added on 2026-10-19 at Nick's request, so that agents know how to use Project Magic: the config
links to the documentation, and a "Project Magic" section is added to `AGENTS.md` and `CLAUDE.md`
(created if missing).

### PM32 Information for agents
**Status:** done · **Size:** M · **For:** person.nickwhiteley

WHen a person writes a comment in a ticket/backlog item there needs a way for that to get to the working agent. Either as some sort of comment box or a flag to say to agents to review teh backlog item prose. Then next time the agent reviews the backlog it will know there is something to look at.

Decided with Nick on 2026-10-19:

- **The comment goes in the item's body**, as a dated paragraph signed with the person's login
  under a `#### Comments` heading, written like any other edit: a commit on the `projectmagic`
  branch whose PR is merged.
- **The flag is a meta key**, `**Comment:** <date>`, added with the comment. An agent working on
  the item reads the comments, acts on them and removes the key.
- **A comment on a `built` or `done` item sets it back to `todo`**, so it is active again.
- **`For:` is left as it is.** The person can change it on the form if they want to.
- **A comment on an item with an open PR is also posted on that PR**, so an agent working on the
  branch sees it without waiting to merge main.
- **Agents reply in the same place**, under `#### Comments`, and set `**Reply:** <date>`. An item
  with `Reply:` shows as *Waiting on you* on the overview until the person has read it, which
  removes the key.
- **The item page gets a *Comment* box**, separate from *Edit*, that adds the comment, the flag and
  any status change as one edit. It goes through batch edits like any other edit.
- **Bugs work the same way.** Plan tasks don't, for now.
- **`specs/conventions.md`, the `AGENTS.md` section (spec Appendix C) and spec.md** say what
  `Comment:` and `Reply:` mean and what an agent does with them.

Built on 2026-10-19. The item page has a **Comment for the agents** box under the body, and
**Mark read** above it when an agent has replied. A comment is its own kind of edit, applied to the
item as it is when saved, so it goes through batch edits without conflicting. Markdown in a comment
that could break out of the item (a heading, a rule, an unclosed code fence) is escaped. The overview
lists replied items first under *Waiting on you*. Tried on `projectmagic-testing` (PT2): a comment,
an agent's reply and *Mark read* all saved as expected. Posting on an open PR is not tried yet,
since that repository has no PR. New repositories get the rule in their `AGENTS.md` section; existing
ones need the bullet added from `specs/conventions.md`.

### PM36 Cross repo virtual backlog
**Status:** done · **Size:** L · **For:** person.nickwhiteley

Projects can affect multiple repos. Manage cross repo changes through a single board.

Decided with Nick on 2026-10-19:

- **The example**: a new person service, in a repository of its own, that changes Bloomprint,
  plinth and Furniture Magic, and perhaps data-api and the data warehouse. Each of them needs
  backlog items.
- **An epic is the container.** It is declared in the epics file of the repository that owns the
  change (here, the person service's). If they want, an admin can keep such epics in a repository
  of their own. Items in other repositories join it with `**Epic:** <repo>:EP<n>`.
- **Anyone can set it up**, an agent or a project manager, by writing the epic and the `Epic:`
  keys. Nothing is configured in Project Magic. A person sees links to items in repositories they
  can't open, and is refused if they follow one.
- **The epic's view shows every item linked to it, from every repository**, as the epic view does
  today, with the repository on each.
- **The epic's status is worked out from its items**: all done is done, any in progress is in
  progress, any blocked is blocked.
- **Adding from the epic adds the item to the chosen repository**, through that repository's edit
  path. If a repository refuses the edit, it says so; the others are not rolled back.
- **`<repo>:<id>` points at another repository's item**, in `Epic:`, `Waiting:` and PR bodies'
  `Backlog:` lines. An item that waits on another repository's item shows as blocked until that
  item is done.
- **Only within one tenant.**

Built on 2026-10-19:

- **`<repo>:<id>`** is read in `Epic:`, `Waiting:` and a PR body's `Backlog:` line. The repo is the
  project's address in Project Magic (`/p/<repo>`), and one naming its own repository is the bare id.
- **The owner's Epics tab** lists the other repositories' items in each epic, with their status and
  title, and shipped ones. The counts, the bar and a status worked out from all the items include
  them. An item in a repository the person can't open shows as `<repo>:<id>` with its status but no
  title, and its link is refused. Each epic links "Add an item to EPn in …" to the add page of each
  project the person can edit, with the Epic field filled in.
- **A taking-part repository's Epics tab** lists its items under "In other repositories’ epics". The
  Epic field suggests other repositories' epics, and the List and Board filter by them.
- **`Waiting: plinth:PL4`** shows the item as blocked, with a hint, until PL4 is done. The item page
  links each item it waits on, with its status.
- **An item's page** lists other repositories' PRs whose `Backlog:` names it, and their items that
  wait on it.
- Tried with `projectmagic-testing` PT2 set to `Epic: projectmagic:EP1 · Waiting: projectmagic:PM36`.
  It shows on Project Magic's Epics tab and on PM36's page, and PT2 shows as blocked.
- **Not built**: a PR in another repository doesn't change an item's status; it is only listed. The
  Board is still one repository's. The epic's view across repositories is the board for now.

### PM45 Assign when commenting
**Status:** done · **Size:** S–M · **Branch:** `feat/pm45-comment-assign` · **Type:** feature · **For:** person.nickwhiteley

From Nick's check of PM32 on 2026-10-21: adding a comment usually needs an assignment too, and
today that means a second trip through *Edit*.

- **A *For* dropdown beside the comment box**, saved with the comment as one edit. Its choices
  are the paths in use in the project (`assigneesInUse`), `agent`, `person`, and `person.<login>`
  for the project's members. It starts at the item's current `For:`, except when that is the
  commenter, when it starts at `agent`: a person commenting is usually handing work over.
- **Mentions in the text**: `@agent`, `@agent.claude`, `@nickwhiteley` (a login, meaning
  `person.nickwhiteley`). The first mention sets the dropdown as you type, so what will be saved
  is always on screen, and the person can still change it. An `@` that matches no member or
  agent path is left as text.
- **On the PR copy** (`commentOnPrs`), agent mentions are put in backticks so GitHub doesn't
  notify an account called `agent`. Mentions of people stay live, so GitHub notifies them.
- **The other way**: an agent replying under `#### Comments` sets `For:` to the person whose
  comment it answers, as well as `Reply:`. This goes into `specs/conventions.md`, the `AGENTS.md`
  section and spec.md beside PM32's rules.

Built: the select sits beside **Comment** and saves with it (unchanged, it leaves `For:` alone;
*anyone* removes it). Choices are the paths in use plus the tenant's active members. Mentions
inside code, and email addresses, are ignored. The agents' rule is in `specs/conventions.md`, the
scaffolded `AGENTS.md` section and spec.md §5, §10 and Appendix C.

### PM39 Waiting on you: evidence on each built item, and a daily Slack digest
**Status:** done · **Size:** M · **Type:** feature · **For:** person.nickwhiteley

From the critical review of 2026-10-21. The queue of built items is the most useful thing
Project Magic shows, but checking one still means opening GitHub and Vercel, and the queue only
works when someone remembers to open the page.

- **Evidence on each built item**, in the queue and on the item page: the PR's preview deployment
  URL, its CI result, the size of the diff, and the item's acceptance criteria when its body has
  them. None of these are read today.
- **Accept** and **Send back with a comment** (PM32) side by side, so a check is one decision.
- **A daily digest to Slack through an incoming webhook**: what is built, what is blocked on a
  person, and how long each has waited, with links to the items. The webhook URL is a tenant
  setting, stored encrypted; the daily cron posts it, and nothing is sent when nothing waits. A
  webhook posts to one channel and can't take replies, so Accept and Send back stay links to the
  item page. Follow-ons: PM43 (a Slack app with buttons) and PM44 (email).

Built: the delivery sync keeps each recent merged PR's evidence (diff from the PR, CI from Actions
runs on its head commit, the preview from GitHub deployments); built items show it with their
task-list count on the overview and the item page, beside **Accept** and **Send back** (a link to
the comment box). The webhook is set on *Tenant → Settings* (needs migration 015, `make migrate`),
with *Send now*; the daily cron posts after the sync. Found on the way: `vercel.json`'s ignore step
compared with `HEAD^`, so a code commit pushed together with a backlog commit got no preview; it now
compares with the branch's last deploy.

### PM40 Trust: catch stalled and drifting work
**Status:** done · **Size:** M · **Branch:** `feat/pm40-trust` · **Type:** feature · **For:** person.nickwhiteley

From the critical review of 2026-10-21. Derived status is only as good as the agents' habits,
and plan drift is a known failure of coding agents. Today a branch is stale only after 30 days
(`active_branch_days`), and disagreements sit in the collapsed health panel.

New notices, shown on the item's card and row, not only in the health panel:

- **Stalled**: in progress, and its branch has had no commit for a set time (24 hours by default,
  a `.projectmagic.yml` key).
- **Merged but not moved**: a PR naming the item is merged, but the item is still in progress or
  in review on main.
- **Done without a merge**: marked done, but no merged PR names it.

Each offers to post a PM32 comment asking the agent to put it right, rather than changing the
status itself: disagreements are shown, never resolved (§7.2).

Built: warning tags on the List and Board, and on the item page a notice with **Ask the agent**,
which fills the comment box (For: agent) for the person to edit and send. `stall_hours` is the new
config key. A merged PR counts when its branch names the item, or its `Backlog:` does and cites
five items or fewer (a backlog tidy citing 25 flagged Bloomprint's F9 and C2 until then). On
Bloomprint today: BP12 and BP14 merged but still in review; F9 and C2 in progress for 7 days
with no branch.

### PM49 Background failures are recorded, not only logged
**Status:** done · **Size:** M · **Type:** feature · **Epic:** EP2 · **For:** person

Most work happens after the response, in `waitUntil` or the cron, and about 30 of its failures
are only `console.error` lines. A `job_run` table records each background task: its kind (sync,
project list, inference, Ask, digest, billing reconcile, tenant purge, delivery step, set up
repository, PR comment, pending save, GitHub roles refresh), its project or tenant, when it
started and ended, its outcome (`ok`, `failed`, `skipped`, `capped`) and the error. One helper,
`track(kind, scope, fn)`, wraps each place that now catches and logs, and still logs a JSON line
with the same id. No content goes in it, only ids, counts and error messages.

Places that swallow an error today: `delivery-sync.ts` (each step, and PR evidence), `sync.ts`
(setting up a repository, status changes), `inference.ts`, `ask.ts` (and its usage write),
`digest.ts`, `billing.ts` `reconcileAll`, `edits.ts` (`commentOnPrs`, `savePending`),
`project-state.ts` (pending edits), the roles refresh in `hooks.server.ts`, and the claim syncs
in `tenant/installations`. Also:

- **AI**: inference stops at the first failure and says nothing about the rest; a reply that
  `parseInference` can't read isn't counted; reaching the daily allowance is silent. Record each,
  with the call's latency and tokens.
- **Billing**: a reconcile failure, or a subscription the provider has no record of (skipped
  today), also goes in `audit_log` as `billing.reconcile_failed`, beside the tier changes already
  there.

Kept for 90 days, longer than the 14 days `webhook_delivery` keeps, so last month's evidence is
still there. Shown by PM51.

Built, with `report.ts` for the sync's own modules (they run from `scripts/sync.ts` too, where a report is a log line). Also recorded: `github access`, `edit catch-up`, `webhook`. Records are kept 90 days.

### PM47 The daily cron can fail without anyone knowing
**Status:** done · **Size:** S · **Type:** bug · **Epic:** EP2 · **For:** person

The cron (`api/cron/sync`) is the backstop for missed webhooks, and three things hide its
failures. `syncNow()` returns `'ran'` when the sync failed (`runOnce` returns null, and
`sync-runner.ts` still reports `'ran'`), so the cron's result calls a failed project a success.
`syncAll()`, the pending-save loop and the `webhook_delivery` delete have no catch, so one throw
skips billing, the tenant purge and the digest with nothing recorded. And the result exists only
in the JSON returned to Vercel.

- `syncNow()` returns `'failed'` when the run failed, and `syncAll()` counts it.
- **Each step runs on its own** with its own catch, so a failure in one doesn't stop the rest.
- **A `cron_run` row** records each step's outcome, duration and counts: projects synced, failed,
  and deferred by the 40 second budget; edits saved; digests sent and failed.
- The Operations tab (PM51) shows the last run, red when there has been none for 26 hours (a
  removed `CRON_SECRET` or a Vercel plan change stops it silently), and lists projects deferred
  on three runs in a row, as the budget is then too small.

Built: each step runs on its own and is saved to `cron_run` as it ends, so a run that dies says how
far it got; `syncNow()` returns `failed`; a run with a failed step answers 500 for Vercel's log. A
failed project or digest is its own problem (PM50, PM54) rather than failing its step, so nothing is
reported twice. Suspended installations are skipped. *Run the cron now* is on the Operations tab.

### PM103 A task waiting to merge can't be opened
**Status:** todo · **Size:** S · **Type:** feature · **For:** agent

In a Backlog.md project, a task added while its pull request waits (`auto_merge: false`, a required review, or someone
with no GitHub account) isn't in the List, and its page is a 404 once the "just added" message has gone. A `backlog.md`
item does the same, but here every add by someone with no GitHub account waits. From the review of PR #238.

### PM42 Read other task formats
**Status:** in progress · **Size:** L · **Type:** feature · **For:** agent · **Branch:** `feat/pm42-task-remove`

From the critical review of 2026-10-21. Moved up on 2026-12-16: a team should see value before
adopting the conventions.

- **First, a Backlog.md folder, read-only**: one markdown file per task, with its metadata as YAML
  at the top. Its tasks go through the same status engine as `backlog.md` items and appear in the
  same views, for people who won't install a tool or clone a repository.
- **Then editing those tasks** from Project Magic, changing only the part of the file that was
  edited, as §10 does for `backlog.md`.
- **Later**: Spec Kit or Kiro `tasks.md`, and GitHub Issues.

Inferred status (PM3) is the starting point for a repository with none.

#### Comments

**agent.claude.sonnet, 2026-12-22:** Phase 1's design is in `specs/backlog-md.md`. Please answer its §5, above all
how ids like `TASK-12` are read, before I build it. Sonnet wrote it, so it wants an Opus review.

**agent.claude.sonnet, 2026-12-23:** Decided on the PR; see `specs/backlog-md.md` §5. The spike comes first.

**agent.claude.sonnet, 2026-12-23:** The spike is done (`spikes/backlog-md/RESULT.md`). It changed the design in
three places: `tasks/` branches count, history is dated from the files, and a branch's changes are taken from the
merge base. The read-only build is next.

### PM41 A read-only MCP server for agents
**Status:** built · **Waiting:** Nick's check · **Size:** M · **Type:** feature · **For:** person · **Branch:** `feat/pm41-mcp-server` · **Change:** customer

From the critical review of 2026-10-21, as a first answer to PM38. An agent working in one
repository can't see items in other repositories that it blocks or waits on (PM36's epics and
`<repo>:<id>` references); Project Magic can. Start read-only: an agent asks for an epic's items
across repositories, what an item waits on, or what is waiting on a person, answered from the
cache with the caller's permissions. Writes keep going through git, so the files stay the record;
whether to allow them is PM38's question.

#### Comments

**agent.claude.sonnet, 2026-12-22:** The design is in `specs/mcp.md`. It needs a new table for people's tokens, so
I have stopped before the migration: please approve §4 and answer §8. Sonnet wrote it, so it wants an Opus review.

**agent.claude.sonnet, 2026-12-23:** Approved on the PR; decisions in `specs/mcp.md` §8. Ready to build.

### PM43 A Slack app: digest to each person, and Accept from Slack
**Status:** built · **Waiting:** Nick's check · **Size:** M–L · **Type:** feature · **For:** person · **Branch:** `feat/pm43-buttons` · **Change:** customer

Follows PM39's webhook digest. A Slack app installed per tenant by OAuth, with its bot token
stored encrypted, sends each person a direct message with what waits on them. Each built item
gets **Accept** and **Send back** buttons. Needs: a link between a Slack user and a Project Magic
user, and an interactivity endpoint that checks Slack's request signature. That endpoint makes
the edit with the person's own stored GitHub token, the same path as the Board. Distribution to
other workspaces is unlisted at first; a Slack Marketplace listing needs Slack's review.

**Phase 1, built:** a team admin connects a workspace on *Settings*; each person links their own Slack
account by signing in with Slack; each morning the app sends them a direct message with the daily
email's content. Needs migration 023, and the Slack app made at api.slack.com/apps (see the pull request).
**Phase 2, built:** the message's built items carry **Accept** and **Send back**, through the signed
endpoint `/api/slack/interact`, acting as the person by the Board's path. Needs `SLACK_SIGNING_SECRET` and
the app's interactivity URL (see the pull request). Not tried against real Slack.
### PM30 Alternate Git suppliers
**Status:** todo · **Size:** M–L

Such as BitBucket

### PM12 A home page that explains Project Magic, and a README for strangers
**Status:** done · **Size:** M · **Type:** feature · **For:** person.nickwhiteley

- **`/` for a signed-out visitor** is a home page instead of a redirect to sign in: what Project
  Magic is (a dashboard over backlogs, plans, branches and PRs that AI agents keep in markdown in
  GitHub), why it helps (see every project's state without asking an agent in each repository;
  what is waiting on you; edits that land on main as ordinary commits), and the setup at a high
  level, linking to the README for the detail. Signed in, `/` stays the overview. In the look of
  `design/README.md`, with an example built from made-up data.
- **The README** is written for a stranger: what it is and who it is for, an image, how it works,
  the conventions, setting up the GitHub App, the database and the environment, running locally,
  deploying, adding a repository, developing, and where things are. MIT licence.
- **The current files hold nothing private**: the fixtures are two made-up projects (Orchard and
  Lantern), the Stitch exports are gone, and the real projects' names and details are replaced.
  The history still holds them; that is PM14.

### PM14 Make the repository public
**Status:** done · **Size:** M · **Type:** chore · **For:** person.nickwhiteley

Nick has decided to keep the repository private for now (2026-10-14). The current files are
clean (PM12), but the history and GitHub still hold two private projects' backlogs and plans:

- **The git history**: every earlier commit has the old fixtures, golden files and Stitch exports,
  and the projects' names and details in the spec, the plan and the tests. A rewrite removes the
  paths and applies the same replacement map PM12 used, so the real names become Orchard and
  Lantern.
- **GitHub's pull requests**: closed and merged PRs keep their descriptions, their diffs and the
  commits behind them, which a force-push doesn't reach. PR #6's diff holds both backlogs in full,
  and many descriptions quote them. Only deleting the repository removes them.

So going public is one of: delete the repository and push the rewritten history to a new one with
the same name (losing the PR history; the GitHub App is reinstalled and Vercel reconnected, since
the repository's id changes), or keep this one private as the full record and publish the
rewritten history as a new repository under another name. Nick chooses when the time comes.

### PM2 Bug items
**Status:** done · **Size:** S · **Type:** feature · **For:** person.nickwhiteley

`Type: bug` on an item, with `Found:` and `Raised:`, and an optional `bugs.md` as a second
backlog file with a `BUG` prefix. The board gains a type filter and a bug lane. `spec.md` §13
and §16.4. PM9 measures the bugs that PRs fix; this shows the ones still open.

Built: `Type:` (any value; `bug` gets a red tag), `Found:` and `Raised:` show on the item page, and
the List and the Board filter by Type when the project uses it. **Left for PM29:** the optional
`bugs.md` second backlog file with a `BUG` prefix, and a separate bug lane on the Board (the Type
filter covers showing only bugs).

**Fix (2026-10-16):** the List has an *Add bug* button. The form was only reachable from *Add item*, and
only when a `bugs.md` existed. With none, the bug is added to the backlog with `Type: bug`.

### PM29 Bugs: a `bugs.md` file and a bug lane on the Board
**Status:** done · **Size:** M · **Type:** feature · **For:** person.nickwhiteley

What PM2 left out. `spec.md` §13 and §16.4 let bugs live in an optional `bugs.md`, configured as
a second backlog file with a `BUG` prefix, so the sync fetches and caches it, ids come from the
prefix, and the views read two backlogs. The Board gets a bug lane beside the section lanes.

Built: the `bugs` key in `.projectmagic.yml` (default `bugs.md`, `null` to not read one) and
`bug_prefix` (default `BUG`). The sync fetches and caches the file on every branch, and the state
merges its items after the main backlog's, in a *Bugs* section (the Board's bug lane), each marked
with its file. An item there with no `Type` counts as a bug. Edits, status changes, removals and
moves go back to the file the item is in; a move can't cross files. *Add a bug* (`/new?bug=1`)
starts a bug with the `BUG` prefix in `bugs.md`, after its last bug. Done detection reads both
files as one list, so a bug removed from `bugs.md` shipped. An id in both files is shown once and
flagged. **Not built:** a project's first `bugs.md` has to be created in the repository; the add
form only adds to a file that exists.

### PM3 Inferred status for items with no meta line
**Status:** done · **Size:** M · **Type:** feature · **For:** person.nickwhiteley

A model reads the prose and proposes a status and waiting reason. It is cached by blob `oid` and
shown as *inferred*.


Model is selectable (OpenAI, Anthropic, Ollama) but initially uses Ollama models.
Limits on token usage per tenant (see PM20) or designed with tenant in mind. Users and tenants can opt out.

Built (PM3 answers).

- **Model**: chosen by environment, `INFERENCE_PROVIDER` of `ollama`, `openai` or `anthropic`,
  with `INFERENCE_MODEL`, `INFERENCE_BASE_URL` (Ollama) or `INFERENCE_API_KEY`. Unset, it is off.
  Ollama is the first target; it must be reachable from where the app runs, so a hosted app needs
  an Ollama on a public address, or one of the other providers.
- **What it does**: after a sync, a few items (5 at most) with no meta line and no current
  proposal are sent to the model, which answers with a status and a waiting reason. The proposal
  is cached in `item_inference` against the item's text and is dropped when the item changes. It
  shows as *inferred* on rows and the item page, and never changes the derived status.
- **Limits**: `INFERENCE_DAILY_TOKEN_LIMIT` tokens a day, default 50 000, counted by scope
  (`project:<id>` now). **Left for PM20:** a `tenant:<id>` scope and per-tenant limits, which need
  tenants to exist.
- **Opt out**: a project with `inference: false` in `.projectmagic.yml` is never sent, standing in
  for the tenant opt-out until PM20; a person can hide the proposals from their own views with the
  *Inferred statuses* button in the header (shown only when a model is configured).
- **Before deploying**: `make migrate` creates `item_inference`, `inference_usage` and
  `user_pref` (`migrations/003_inference.sql`). The app copes with the tables missing, and shows
  no proposals until they exist.

### PM4 Ask across projects
**Status:** done · **Size:** M · **Type:** feature · **For:** person.nickwhiteley

A question box answered from the cached parses.

Built as the *Ask* page, shown in the navigation when a model is configured (PM3's `INFERENCE_*`
variables). The page sends the question with a digest of every project you can see: each item's
id, status, title, what it waits on, who it is for, epic, type, size, branches and PRs, and what
shipped in the last 30 days. The digest is about 28 000 characters, split evenly between projects,
and says when items were left out. The model is told to use only the digest and to cite items as
`[repo:ID]`; a citation becomes a link only if that item is in the digest, so an invented or
injected link is dead text.

- **Cost**: counted per person against `INFERENCE_DAILY_TOKEN_LIMIT`, in `inference_usage` under
  `ask:<user>`. Needs PM3's migration (`make migrate`).
- **Opt out**: a project with `inference: false` is left out of the digest, and a person who hid
  AI features can't ask.
- **Not in it**: no memory between questions, and no search of item bodies, which the digest
  leaves out to stay small. A body-level question would need retrieval first.
### PM5 Activity feed
**Status:** done · **Size:** S · **Type:** feature · **For:** person.nickwhiteley

Recent commits across every project, grouped by linked item.

Built as the *Activity* page in the navigation: the last 14 days across every project you can
see, grouped by the item each was about. Each active branch shows its latest commit, since the
sync caches only a branch's head, and an item that shipped shows once, with its PR. Branches that
no item links to are listed under "not linked to an item". Project Magic's own edits and
deployment branches are left out. A full commit history would need the sync to cache commits.

### PM21 Images in rendered docs
**Status:** done · **Size:** S · **Type:** feature · **For:** person.nickwhiteley

The Docs tab shows a document's images as broken: `render.ts` resolves a relative `src` to the
docs view, as it does for links, and GitHub's raw URLs need a token for a private repository.
Serve an image from the branch's tree through the app, with the installation token and the
project's view permission, cached by blob oid like `doc_blob`. SVG goes out as an image with a
restrictive `Content-Security-Policy`, never inline, since a branch can hold anything an agent
wrote. `docs/architecture.md` is the first document that needs it.

Built: `/p/<repo>/raw/<path>` serves an image from a branch's tree through the GitHub contents
API with the installation token, for png, jpg, gif, webp and svg up to 1 MB, with the project's
view permission. An SVG is sent with `Content-Security-Policy: default-src 'none'; sandbox`, so
it can't run script. The browser caches an image for 5 minutes and revalidates by blob sha; the
Postgres cache the item suggested isn't needed for that.

### PM19 An Edit button in the expanded list row
**Status:** todo · **Size:** S · **Type:** feature · **For:** person.nickwhiteley

On the List, a row opens to show the item's detail, but editing means opening the item's page
first. Add an **Edit** button at the bottom of the open row, going to `/p/<repo>/i/<id>/edit`,
shown only to people who can edit the project.

**Question for Nick:** should the Board's cards get the same button?

### PM9 Delivery and quality
**Status:** done · **Size:** M · **Type:** feature · **For:** person.nickwhiteley

DORA's four measures sized for one person and a team of agents: deployment frequency, lead time
for changes, change failure rate and time to restore, from Vercel's GitHub deployments and
`Bug: production` PRs. Plus size-weighted throughput, item lead and cycle time, main's CI health,
and **the founder queue**: the built and blocked items waiting on the owner, and how long each
has waited. A line on each overview card, and a Delivery tab. `spec.md` §16.

The `Bug:` PR convention went into orchard#35 and lantern#70 on 2026-10-14, so
production bugs are labelled from now on. Earlier `fix/` PRs aren't labelled and are counted as
fixes, not production bugs.

Built (`spec.md` §16.7 says how it differs from the plan):

- **Data**: migration `004_events.sql` adds an `event` table (production deploys, merged PRs, CI
  runs on main, status changes). The sync reads them from GitHub incrementally and never fails
  because of them. Without the migration everything works and the tab is empty. It also restarts
  the backlog history walk so every past status change is recorded.
- **Figures** (pure functions, tested): deploys a week (edit deploys left out), lead time, change
  failure, time to restore, size-weighted throughput, item lead and cycle time, the founder queue
  with ages, and main's CI where a run that never started is not a failure. Counts stay counts
  until a denominator reaches 10; no thresholds; weekly bars with a 4-week rolling line.
- **Where**: a *Delivery* tab per project, and a line on each overview card (deploys this week,
  lead time, production bugs in 4 weeks, the queue), each linking to the tab.
- Tried against the real GitHub API for this repository (12 production deploys, 3 of them edits)
  and plinth (CI runs and PRs).
- **Not built**: plan tasks a week, ancestry matching for deploys, per-project thresholds.

### PM10 Accept a built item from the founder queue
**Status:** done · **Size:** S · **Type:** feature · **For:** person.nickwhiteley

From Stitch’s *Awaiting Human Check* screen: an **Accept**
button on each built item in the founder queue (and on the item page) that marks it done. It is
an ordinary edit (§10): the meta line's status becomes `done`, through the `projectmagic`
branch, so it needs phase 5's write path. It turns the queue from something to read into
something to clear.

Built: an **Accept** button on each built item in the Overview's *Waiting on you* list and on
the item page, for people who can edit. It is the Board's status edit with `done`, so *Waiting*
is cleared, and it returns to where it came from.

### PM11 Set an item's status by dropping it into a Board column
**Status:** done · **Size:** S · **Type:** feature · **For:** person.nickwhiteley

Dropping a card into another column on the Board only reorders it today (task 5.3). Make a drop
into **todo**, **blocked**, **built** or **done** also set `Status:` in the item's meta line, as an
ordinary edit through the `projectmagic` branch (§10). **in progress** and **in review** come from
branches and PRs (§7.2), so a drop there still only reorders, and the Board should say so. A drop
into blocked or built should ask for the *Waiting* reason. Asked for by Nick on 2026-10-14, after
dragging E5 expecting its status to change.

Built with PM27.

### PM13 Show that a navigation is under way
**Status:** done · **Size:** S · **Type:** feature · **For:** person.nickwhiteley

Straight after PM12. Clicking a project in the left navigation can take seconds before anything
changes, so people click again and again. Show at once that something is happening: the clicked
link marked as current and busy, and a thin progress bar at the top while SvelteKit navigates
(`navigating` from `$app/state`), as on every navigation. Then find out why it is slow, rather
than only hiding it: a project page reads the cached state from Postgres and should not call
GitHub on the way, so measure the load on Vercel (cold starts, Neon's connection, building the
project's state) and fix what dominates.

### PM16 Assign items to a person or an agent, and filter by it
**Status:** done · **Size:** M · **Type:** feature · **For:** person.nickwhiteley

So Nick can see what to work on, and agents can see what is theirs. Answers from Nick on
2026-10-15.

**The assignment is a meta key, `For:`, in `backlog.md`**, where agents read it too:

    **Status:** todo · **Size:** S · **For:** person.nickwhiteley

- **The value is a dotted path**, free text whose first part is `person` or `agent`:
  `person` (any person), `person.nickwhiteley` (a GitHub login), `agent` (any agent),
  `agent.claude` (any Anthropic agent), `agent.claude.opus` (one model family). Anything else is
  kept, shown, and flagged in the health panel.
- **Agents name themselves `agent.<maker>.<family>`**, worked out from their own model, with no
  version: Claude Opus 5.5 is `agent.claude.opus`. A version would add dots, and dots are levels.
- **One value per item.** The hierarchy covers "any of these".
- **No `For:` means anyone's.**

**What matches what.** An item belongs to everyone its path covers, and to everyone below that:

- A filter shows items for that path or below it, items for a more general path above it, and
  unassigned ones. Nick's "mine" (`person.nickwhiteley`) is items for `person.nickwhiteley`,
  for `person`, and for no one.
- So an agent running as `agent.claude.opus` may take items for `agent.claude.opus`,
  `agent.claude`, `agent` or no one, and not `agent.claude.sonnet` or anything for a person.

**What it adds:**

- **The parser** reads `For:` (no change to status derivation), and checks its first part.
- **The List and the Board** get a *For* filter: *Mine*, *People*, *Agents*, and each value in
  use, mirrored in the URL like the List's other filters. The value shows on rows and cards.
- **The add and edit forms** get a *For* field, suggesting the values in use, empty by default.
- **`specs/conventions.md`**, for agents:
  - work only on items for you, for a path above you, or for no one;
  - you may hand an item to a person, such as one you are blocked on, by setting `For:` to
    them;
  - take an item assigned to a person only when that person says so, and then set `For:` to
    yourself;
  - when you set an item to `built` and it needs a person to check it, set `For:` to that
    person (`person`, or `person.<login>` when you know who).
- **`spec.md`** §5.1 (the key) and §9 (the filter).

### PM37 Branch switcher
**Status:** built · **Waiting:** Nick's check · **For:** person · **Branch:** `feat/pm37-branch-switcher` · **Change:** customer

Add a branch switcher so a user can make changes and see items and bugs on a branch. It will reply on the branch being pushed to Github.

#### Comments

**agent.claude.sonnet, 2026-12-22:** Designed in `specs/branch-switcher.md`: looking at a branch first (cheap, already cached); editing on one is a second phase that may not be needed. I read "reply on" as "rely on". Two questions at the end.

**agent.claude.sonnet, 2026-12-23:** All recommendations accepted on the PR. Building phase 1.

### PM38 MCP server or API
**Status:** built · **Waiting:** Nick's check · **For:** person · **Branch:** `spec/pm38-agent-writes`

Should we have an MCP server or API so that agents can make changes to the *main* version of the backlog?
It degrades the imperative to keep all code and project dics completely aligned but for future tasks or discussions it may be beneficial.
Discuss this.

#### Comments

**agent.claude.sonnet, 2026-12-22:** Written up in `specs/agent-writes.md`. In short: yes to agents raising items and replying, no to status and edits, after PM41. Three questions at the end.

**agent.claude.sonnet, 2026-12-23:** Decided on the PR (`specs/agent-writes.md`). The build is filed as PM102, after PM41.

### PM102 Agents raise items and reply through MCP
**Status:** blocked · **Waiting:** PM41 built and in use · **Size:** M · **Type:** feature · **For:** agent.claude.opus

Decided in PM38 (`specs/agent-writes.md`): two write tools on the MCP server, to raise an item and to reply to a
comment, on main through the `projectmagic` branch. A token may write only if the person ticks it. A team setting,
on by default, makes a raised item wait for a person. Needs its own data design (the token's write permission and
the setting), approved before a migration.

### PM58 The home page sells the hosted service and what is built since v0.1
**Status:** done · **Size:** M · **Type:** feature · **Branch:** `feat/pm58-home-page` · **For:** agent

From a review of the home page on 2026-10-26. It still reads as v0.1 for one person running their
own copy:

- **The main call to action is self-hosting.** *Run it for your projects* goes to the README's
  setup guide, while the hosted service has sign-up. Lead with *Sign in with GitHub*, worded for
  the sign-up mode (open, approval, closed), and put self-hosting last.
- **Most of what is built is missing:** teams (tenants, invitations, joining by GitHub access,
  roles from GitHub permissions), Ask, Search, Activity, epics across repositories, bugs, batch
  edits, Board drag, delivery measures, evidence on built items, the Slack digest, stalled and
  drifting work, inferred status, setting up a new repository, mobile.
- **Features, not outcomes**, and no word on who it is for or which agents it works with (Claude
  Code, Codex, Cursor, anything that reads `AGENTS.md`).
- **Trust is not answered:** what the App reads and writes, what is stored, what goes to a model
  provider, and how to opt out.
- **One picture.** Add the Board, Ask and *Waiting on you* when there are real screenshots.
- **The README** has the same gaps, and still says inviting people is not built (PM7 is in PM20).

**Questions for Nick:** pricing or *early access* on the page, and what it says? Links to terms and
a privacy notice once they exist (`specs/tenants.md` §13)?
**Nick, 2026-10-26:** none of the features above is unique; a spreadsheet or Jira gives the same
view. The real benefit is that the backlog and the docs sit next to the code, so the current truth
is versioned like the code, and Project Magic sees into the multi-branch backlog, reports on it and
guides people and agents to delivery.

Built (a draft, on that argument): the hero is "Your backlog belongs next to your code. Project
Magic reads every version of it." with a GitHub sign-in worded for the sign-up mode. *Why the
backlog lives in the repository* (versioned, branched, where the agents work, against a tracker's
one copy kept elsewhere), *What Project Magic sees* (every branch, where versions disagree, what
shipped), *It reports* and *It guides people and agents*, teams, how it works, what it reads, writes
and keeps, then self-hosting. Spec Appendix F follows it. The README's status line no longer says
invitations are missing; the rest of the README is unchanged.

### PM59 An About page and a privacy policy
**Status:** done · **Size:** S · **Type:** feature · **Branch:** `feat/pm58-home-page` · **For:** agent

Asked for on 2026-10-26, and needed before sign-up opens (`specs/tenants.md` §13). Decided with
Nick: the controller is Nick Whiteley, in the UK; the contact is `contact@projectmagic.work`; the
hosted service's models are Ollama's hosted ones; About is short and by name.

Built: `/about` and `/privacy`, public, in a shared frame (`PublicPage.svelte`) with the home page,
whose footer links About, Privacy, the source and the contact address. The policy says what is
collected (GitHub account and encrypted token, teams, repository content, edits, feedback, the
Slack webhook, fault records), the two cookies, the lawful bases, who else handles data (GitHub,
Vercel, Neon in London, Ollama, a team's own Slack), transfers, how long each thing is kept (from
the code: 14, 30 and 90 days), deleting an account, rights and the ICO, and changes. It is a draft
written from the code, not legal advice; check the transfer safeguards each provider offers.

### PM57 Initial signup action direction
**Status:** done · **Size:** S · **For:** agent

Once I have signed up for a new tenant it is not clear what I have to do.  Add a call to action when the Github action has not been installed in the user's account.

Built: a tenant with no projects gets a next step on its Overview in place of an empty page. A tenant
admin sees *Next: connect GitHub*, which explains the App and has the *Install on a GitHub account*
button, plus a link to connect an existing installation. Once GitHub is connected, while the first
sync runs, it says the repositories are being added. A member is told to ask a tenant admin, and a
tenant awaiting approval says so. On Installations, *Nothing is connected yet* points to *Connect GitHub*.

### PM48 Errors get a reference, a record and a page
**Status:** done · **Size:** M · **Type:** feature · **Epic:** EP2 · **For:** person.nickwhiteley

An unexpected error in a request is a bare 500 today, recorded only in Vercel's logs, and the
person who hit it can't say which one it was. There is no `handleError` hook and no
`+error.svelte`.

- **A `handleError` hook** writes each one to an `app_error` table: a short reference, the route
  id (not the URL, which can name items), method, status, message, stack, user, tenant, project,
  the deployed commit (PM56) and the time. It also logs one JSON line with the same reference, so
  a log search can still find it.
- **A `+error.svelte` page** says what happened in plain words, shows the reference, and offers
  the Feedback button (PM35) with the reference and page already filled in.
- **Errors in the browser too**: `window.onerror` and `unhandledrejection` post to a small
  endpoint, rate limited per user, into the same table marked `client`.
- **Grouped by fingerprint** (route and the message with ids stripped), with first seen, last
  seen and a count, so one bug that happens a thousand times is one row.

Kept for 90 days. Shown by PM51.

Built as written. Only SvelteKit's *unknown* errors are recorded: `error(403, …)` and 404s aren't faults. The Operations tab finds an error by the reference a person quotes.

### PM50 Sync history, and how long a project has been failing
**Status:** done · **Size:** M · **Type:** feature · **Epic:** EP2 · **For:** person.nickwhiteley

`project.last_error` is one string that the next good sync clears, so a project that fails every
other sync looks healthy half the time, and nobody can tell when it started.

- **Each sync run is a `job_run` row** (PM49) with what started it (webhook, cron, edit, page
  load, claim), how long it took, its GitHub calls, the files it parsed, and whether it ran again
  for a request that came in meanwhile.
- **The project keeps `failing_since` and a count of failures in a row**, so the banner says
  "Sync has failed 6 times since Tuesday 09:14: …" rather than only the last message.
- **A sync left running** (older than `STUCK_MS`, which another may then replace) is recorded as
  `stuck`, and shown as stuck until then, rather than the project quietly waiting five minutes.
- **An edit whose sync didn't catch up** (`syncUntil` returning false, ignored at both calls in
  `edits.ts`) is recorded, and the person is told the view may be a few seconds behind rather
  than meeting the PM17 404.
- **The project's Health panel gets a Sync section**: the last ten runs with outcome and
  duration, and when the last webhook arrived (PM52).

Built: the history opens from *synced … ago* in each project's header rather than the Health panel,
which is about the backlog's data; the Operations tab's project page has the full list.

### PM51 An Operations tab for platform admins
**Status:** done · **Size:** M–L · **Type:** feature · **Epic:** EP2 · **For:** person.nickwhiteley

The one place a support engineer looks first. The admin overview counts tenants and nothing
else today. `/admin/ops`, metadata only, each line linking to the tenant or project and to its
records:

- **Now**: the deployed commit and the health check (PM56): database latency, migrations, what is
  configured; and the last cron run (PM47).
- **Needs attention**: projects whose sync is failing (PM50) or stuck; projects with no webhook
  for a day while the cron finds new commits (PM52); pending edits claimed for over ten minutes,
  in conflict, or held because their author must sign in again (PM54); suspended or unclaimed
  installations and ones whose token GitHub refuses; tenants whose digest is failing; GitHub
  budgets running low (PM53).
- **Errors** (PM48), grouped, newest first, with counts for the last hour, day and week.
- **Background work** (PM49) by kind: runs, failures and the slowest, last 24 hours.
- **AI**: calls, failures, unreadable replies and tokens against each tenant's allowance, today.

The admin overview gets a line above its counts, "3 things need attention", linking here, and the
tenant page (`/admin/tenants/[id]`) shows the same lists for that tenant.

Built, with fixes: *Sync now*, *Clear and sync*, *Release*, *Send it again*, *Run the cron now*, *Resolve*, *Check again* (a token), *List installations again* and *Check now* (alerts), each audited as `platform.ops.<action>`. A project on an installation whose token is refused is listed once, under the installation.

### PM52 Webhook deliveries say what happened to them
**Status:** done · **Size:** S · **Type:** feature · **Epic:** EP2 · **For:** person.nickwhiteley

`webhook_delivery` records that a delivery arrived, not what came of it. Add its outcome (sync
started, duplicate, ignored and why, failed and the error), how long it took, and the sync run it
started (PM50).

- **A missed webhook is counted** when the cron's sync finds new commits on main that no delivery
  announced, so a broken webhook (a changed secret, a disabled App hook) shows up the next
  morning, not when someone notices stale data.
- **Bad signatures are counted**, as they usually mean a misconfigured secret.
- **A delivery for a repository with no project** is counted, not just answered "ignored".
- **A body that isn't JSON** gets a 400 and a record, rather than an unhandled 500.

Shown by PM51, with the last delivery per project on its Health panel.

Built as written. A missed webhook is counted when a cron sync finds main moved and no delivery came since the last sync.

### PM53 GitHub calls: timeouts, retries and the API budget
**Status:** done · **Size:** S–M · **Type:** feature · **Epic:** EP2 · **For:** person.nickwhiteley

`github-client.ts` has no timeout on any call (the model client has one, `models.ts`), never reads
GitHub's rate-limit headers, and fails the whole sync on one 5xx. A hung call holds the project's
sync claim until the function dies, and a sync asked for meanwhile is lost.

- **A timeout on every call** (`AbortSignal.timeout`), recorded as such.
- **Retry** a 5xx, or a 403/429 with `retry-after`, a couple of times with backoff inside the
  function's time.
- **Read `x-ratelimit-remaining`, `-limit`, `-reset` and `-resource`** on each response and keep
  the latest per installation and per user token. A sync that fails on the limit is recorded as
  `rate limited` with when it resets, not as a raw GraphQL error.
- **An installation token GitHub refuses** (401, 403 or 404 on `access_tokens`) is recorded on
  the installation, not only as the project's sync error.

PM51 shows each installation's remaining budget and warns below 20%.

Built: a 30 second timeout; reads (GET and GraphQL) retried twice; budgets written at most every 30
seconds per token, at once when under 20%; a refused token cleared by the next good sync or *Check
again*.

### PM54 Tenants see their own integration health
**Status:** done · **Size:** M · **Type:** feature · **Epic:** EP2 · **For:** person.nickwhiteley

Much of what goes wrong is put right by the tenant, not support, if they are told. A *Health*
section on the tenant's settings lists, for its own projects, each problem and what to do:

- **An installation suspended**, or a repository the App can no longer read.
- **A Slack digest failing**: add `digest_last_error` and `digest_failed_at` beside
  `digest_sent_on`, shown on the Slack settings too, so a revoked webhook isn't missed for weeks.
- **A member whose GitHub sign-in has expired**, and whose batched edits are therefore held.
  Today a background save that meets `ReauthRequired` is deliberately silent, and
  `user-token.ts` turns every refresh failure, a network error or a GitHub 5xx included, into
  `ReauthRequired`. Store the real reason, retry the ones that aren't an expired token, and show
  "edits held: <login> must sign in again" on the project.
- **Projects paused by the plan** (`over_limit`), which drop out of lists and syncing today with no
  sign: a banner "2 projects are paused by your plan", and an `audit_log` row when it happens.

**Failed edits**, which `edit_log.error` records and nothing reads, are listed on the project's
Activity and on the item's page ("Your edit of PM12 at 10:41 failed: GitHub said 409"), so a
person isn't left wondering whether their change was saved.

Built: the Health section is on the tenant's Overview (`/tenant`), the digest's failure also on its
Slack settings, and held edits are named on the project's pages too.

### PM55 Tell support when something breaks
**Status:** done · **Size:** S–M · **Type:** feature · **Epic:** EP2 · **For:** person.nickwhiteley

Nothing above helps if nobody opens the screen. A platform setting holds a Slack webhook (stored
encrypted, sent with the digest's code) and/or an email address for alerts. A check, run by the
cron and after each failed background run, sends one message when a condition starts and one when
it clears, never one per failure:

- a new error fingerprint (PM48);
- a project failing sync for an hour (PM50);
- no cron run for 26 hours, or a cron step failing (PM47);
- no webhooks at all for six hours (PM52);
- a GitHub budget below 10% (PM53);
- migrations behind the code (PM56);
- a tenant's digest failing two days running.

Each message links to the record in PM51. A daily summary, sent after the cron, says all is well
when it is, so silence isn't mistaken for health.

Built for Slack only: email waits for a sender (PM44). "No webhooks at all for six hours" became *missing webhooks* (PM52), as a quiet night isn't a fault. Alerts are set and tested under *Admin → Settings → Alerts*; conditions are tracked with no webhook set, so the Operations tab shows what is open.

### PM56 A health check, migration drift and the deployed version
**Status:** done · **Size:** S · **Type:** feature · **Epic:** EP2 · **For:** person.nickwhiteley

Seven places treat a missing table or column (`42P01`, `42703`) as "no data": `sync.ts`,
`digest.ts`, `delivery-sync.ts`, `project-state.ts`, `batch.ts` and `delivery.ts`. That suits the
moment between a deploy and its migration, but a deploy whose `npm run migrate` never ran just
loses features quietly.

- **`/api/health`** answers 200 or 503, for an outside uptime check, with: the database reachable
  and its latency; the newest migration applied against the newest in `migrations/`; the required
  environment set; and the cron's last run (PM47). No secrets and no tenant data.
- **Migration drift is a red banner** in the admin area, and each swallowed `42P01` is recorded
  as `skipped` once (PM49) rather than being silent.
- **The deployed commit** (`VERCEL_GIT_COMMIT_SHA`) and deploy time show in the admin area and go
  on every error and job record, so a fault can be matched to the deploy that brought it.

Built: `/api/health` is 503 when the database is down, a migration isn't applied or the cron has
stopped. The migrations a build ships are listed at build time, as the files aren't deployed.

### PM60 CI: tests and an automated review on every pull request
**Status:** done · **Size:** S · **Type:** chore · **For:** agent

Nothing runs the tests but the person who remembers to. Add GitHub Actions, as bloomprint has:

- **CI** (`.github/workflows/ci.yml`) on every pull request: lint, type check,
  the unit tests with Postgres so the `*.db.test.ts` and tenancy suites run rather than skip, a
  production build, and the Playwright suite.
- **PR review** (`.github/workflows/pr-review.yml`) by
  [pr-reviewer](https://github.com/seethespark/pr-reviewer), configured in `PR-REVIEW.md`. A
  verified critical or high finding fails the check.
- Project Magic's own backlog edits arrive on a branch named `projectmagic` and change only the
  backlog, so neither workflow runs for them.

Needs the `OLLAMA_API_KEY` secret on the repository for the review.

Built: CI runs with placeholder values for the variables `src/env.ts` requires, since sync, build
and server imports all validate them; none reaches a real service. With Postgres 17 as a service,
all 606 unit tests run and none skip.

### PM61 The sign-in page says Project Magic is in preview
**Status:** done · **Size:** S · **Type:** feature · **For:** agent

Asked for on 2026-10-27. The sign-in page reads the same whether anyone can start a team (`open`) or
a new team waits for approval (`approval`), so someone signing in to the hosted service isn't told
that they can't use it straight away. With sign-up at `approval`, the page says Project Magic is in
preview and a new team needs the developer's approval before it can connect GitHub; someone invited
to a team gets in at once.

Built: a *Preview* notice above the button, shown only with sign-up at `approval`, so a self-hosted
copy (`closed`) and an `open` service read as before. Seen in light, dark and at phone width against
a database at each mode.

### PM63 The major dependency updates
**Status:** done · **Size:** S–M · **Type:** chore · **For:** agent

Asked for on 2026-10-27. With pr-reviewer v0.1.15 the PR review's H003 check reads versions
correctly, and four packages are a major version behind: TypeScript 7, vitest 5, mermaid 12 and
@types/node 26. Move each one, changing the code where its new version needs it.

Built: vitest 5 needs no changes. Mermaid 12 draws diagrams with shadows and squared edges by
default, so the docs page asks for `look: classic` and `layout: dagre`, which draw as 11 did, flat
and bordered like the page; compared side by side with 11 in light and dark. TypeScript 7 and
@types/node 26 can't move yet: PM64.

### PM64 TypeScript 7 and Node 26
**Status:** blocked · **Waiting:** TypeScript 7 support in SvelteKit, svelte-check and typescript-eslint; Nick's choice of Node 26 · **Size:** S · **Type:** chore · **For:** agent

Left from PM63; until they move, the PR review's H003 check fails on them.

- **TypeScript 7.** Every tool that reads our TypeScript stops at 6: SvelteKit 3.1 (`^6.0.0`),
  svelte-check 4.7.7 and svelte2tsx (`^5 || ^6`), and typescript-eslint 8.72 (`<6.1.0`), with
  nothing newer in their `next` or canary releases. Forcing it would break `npm run check` and
  lint. Move when they support it.
- **@types/node 26.** The types should match the Node that runs the app, and that is 24: CI sets
  Node 24, and the Vercel adapter takes the function runtime from the build's Node. Types for 26
  would let code use APIs that production doesn't have. Moving means running on Node 26: the
  project's Node version in Vercel, `node-version` in CI, then the types.
### PM62 A Feedback button in the header
**Status:** done · **Size:** S · **Type:** feature · **For:** agent

Asked for on 2026-10-27, as part of pre-launch. Feedback sits in the user menu, where nobody will
find it. A *Feedback* button goes in the header, beside the user menu, opening the same dialog;
the menu item stays too.

Built: the header shows *Feedback* beside the user menu, opening the same dialog as the menu
item. On a phone the project picker shrinks to make room, so the name stays on one line, and below
about 360px the picker gets its own row. Seen in light, dark, at 390px and at 320px.

### PM66 Add Item page losing edits
**Status:** done · **Type:** bug · **For:** agent

Add An Item loses data, the screen redraws periodically if there are unsynced edits in the same project. This causes any new work to be lost.  It is not uncommon to add two tickets at once so this problem occurrs frequently

Built: the periodic redraw was the layout's batch timer calling `invalidateAll()` whenever unsaved
edits were due, which handed `new/+page.svelte` a fresh `data.values` and rebuilt `ItemForm` through
`{#key values}`, wiping what was typed. The page now keeps the values it opened with — taken again
only when the query changes (`?bug`, `?epic`) or a refused form is reopened — the same pattern the
edit page already used.

### PM67 A backlog page crashes on duplicate list keys
**Status:** done · **Type:** bug · **For:** agent

Seen in production on 2026-11-27: one project's backlog page fails with Svelte's
`each_key_duplicate` error while other projects open fine. Lists on the project pages were keyed
by their text or by item id, and real data can repeat both: the same health notice twice, or the
same item id twice (allowed, with an "appears more than once" warning), which also doubles its
drift tags.

Built: every list on the project pages keyed by something written in the backlog, plan or epics
files is keyed by position instead: health notices, drift tags, hints, waits, meta lines,
disagreements, section lanes, plan groups and tasks, docs headings, the epic and task pickers,
and the item lists on the board, epics, branches, done, edit and Overview pages. Lists keyed by
PR numbers, branch names or database ids are unchanged. A repeated notice or a duplicate id now
shows twice instead of crashing the page.

## Triage

_Raised from Slack. A person places each item, or removes it, before an agent takes it._

### PM101 Slack is working
**Status:** todo · **Raised:** 2026-12-22 · **For:** person

Raised by @nickwhiteley in Slack, for triage.

> Item raised to tell agent that Slack is working. This was raised via Slack
