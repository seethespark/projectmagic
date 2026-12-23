# Data design: meeting the standard's data rules (PM88)

**Approved by Nick on 2026-12-18**, with its eight decisions (§10), on PR #173. Production is rebuilt
empty rather than migrated (§8), so the old migrations are deleted and numbering starts at 1 again. PM91,
PM89 and PM90 build it, in that order.

The rules it applies, from `standards.md` §3 and `features.md` (*Identifiers*, *Shadow logs and the data
API*, *Erasure and retention*), with the contract in the standards repo's `patterns/data-api.md`:

- Every table has `created_at` and `deleted_at`; every table that can change has `updated_at`, set by a
  trigger, never by code.
- Deletes are logical only. PII is obfuscated on delete: accounts become tombstones.
- Every entity table has a shadow log, `<table>_log`, filled by a trigger.
- Table and view names are full words.
- Keys are UUIDv7 named after their table (`account_id`, not `id`).

## 1. Where things stand

48 tables, from 23 migrations. 11 have `created_at` and only `tenant` has `deleted_at`. Code sets
`updated_at` on `github_budget` and `platform_setting`. There are no shadow logs. 17 tables have an integer
key named `id`, and `installation.id` is GitHub's own number. 38 foreign keys cascade on delete. 30 hard
deletes run in 13 server modules, among them deleting an account (`members.ts`), purging a deleted team
(`platform.ts`) and removing a member or a Slack link.

## 2. Four kinds of table

The rules fit each table differently depending on what it holds, so every table is one of four kinds.

| Kind | Holds | Key | Timestamps | Deletes | Shadow log |
| --- | --- | --- | --- | --- | --- |
| **Entity** | Things people make and change: teams, accounts, projects, memberships, settings, billing | `<table>_id uuid`, UUIDv7 | `created_at`, `updated_at`, `deleted_at` | Logical. Erasure scrubs PII | Yes |
| **Extension** | One row per entity, holding more of it (`tenant_setting`, `account_email`) | The entity's key, named after it | As entity | With its entity | Yes |
| **Record** | What happened: audit entries, errors, edit attempts, runs, deliveries, feedback | `<table>_id uuid` | `created_at`; `updated_at` where it closes (a run ends) | None, except retention, as `features.md` sets for operational records | No: an `<app>_extract` view, as `patterns/data-api.md` §2 says for append-only tables |
| **Cache** | Copies of what is in GitHub, which can be discarded and rebuilt by a sync | Natural (git object id, branch name) | `created_at` | Replaced by the sync | No |

Token tables (`sign_in_link`, `setup_state`) are records that are exempt from logs as one-time tokens
(`patterns/data-api.md` §2). They are removed after they expire, as retention.

**Decide (1):** caches move to their own schema, `cache`, outside the entity rules. They gain `created_at`,
but not `deleted_at`, `updated_at` or keys of their own. The reason is `spec.md` §2: *the repository is the
database*. A cache row is a copy of a git object or of a branch's state. Logically deleting a copy keeps
stale data that no reader wants, and the sync rewrites these tables in bulk on every push. This is recorded
in `PROGRESS.md` as the one departure.

## 3. Every table

The new name is given where it changes. Old names are on the left.

### Entities

| Table | New name and key | PII and secrets | Notes |
| --- | --- | --- | --- |
| `app_user` | `account`, `account_id` | `name`, `github_login`, `login_email`: direct. `github_id`: indirect. `refresh_token_enc`: secret, excluded from the log | `disabled_at` stays. `user_pref`'s three columns fold in |
| `tenant` | `tenant`, `tenant_id` | none | `deleted_at` already. `slug` unique among undeleted |
| `project` | `project`, `project_id` | none | `github_repo_id` unique. `uninstalled_at` stays, beside `deleted_at` |
| `installation` | `installation`, `installation_id` | `account_login`: indirect (a person's login for a personal account) | GitHub's number becomes `github_installation_id`, unique |
| `tenant_member` | `tenant_membership`, `tenant_membership_id` | none | `(tenant_id, account_id)` unique among undeleted |
| `membership` | `project_membership`, `project_membership_id` | none | `(account_id, project_id)` unique among undeleted |
| `invitation` | `invitation`, `invitation_id` | `github_login`, `email`: direct. `token_hash`: excluded | |
| `support_session` | `support_session`, `support_session_id` | none | |
| `slack_link` | `slack_link`, `slack_link_id` | `slack_user_id`: indirect | Unlinking becomes a logical delete |
| `tier` | `tier`, `tier_id` | none | |
| `tier_quota` | `tier_quota`, `tier_quota_id` | none | `(tier_id, quota)` unique |
| `flag` | `feature_flag`, `feature_flag_id` | none | `key` unique; overrides refer to the id |
| `tenant_flag_override` | `tenant_flag_override`, `tenant_flag_override_id` | none | `on_` becomes `enabled` |
| `tenant_quota_override` | `tenant_quota_override`, `tenant_quota_override_id` | none | |
| `billing_price` | `billing_price`, `billing_price_id` | none | |
| `subscription` | `subscription`, `subscription_id` | none | |
| `checkout` | `checkout`, `checkout_id` | none | |
| `error_group` | `error_group`, `error_group_id` | `message`: may hold data; scrubbed with the account it names | `fingerprint` unique. Resolving is audited by its log |
| `pending_edit` | `pending_edit`, `pending_edit_id` | `op`: an item's text | **Decide (2):** a committed or discarded edit is logically deleted. `edit_attempt` records it either way |

### Extensions

| Table | New name, keyed by | PII and secrets | Notes |
| --- | --- | --- | --- |
| `tenant_setting` | `tenant_setting`, `tenant_id` | `slack_webhook_enc`: secret, excluded | |
| `user_email` | `account_email`, `account_id` | `email`: direct | |
| `user_pref` | folded into `account` | none | |
| `billing_customer` | `billing_customer`, `tenant_id` | none | |
| `slack_install` | `slack_installation`, `tenant_id` | `bot_token_enc`: secret, excluded, and cleared on delete | Removing it becomes a logical delete |
| `platform_setting` | left to PM94 | Secrets, once PM94 moves them in | PM94 designs the settings table to `features.md`'s *Settings in data* |

### Records

| Table | New name and key | Kept | Notes |
| --- | --- | --- | --- |
| `audit_log` | `audit_entry`, `audit_entry_id` | Always. A team's purge scrubs its PII instead of deleting it | Renamed so it can't be mistaken for a shadow log |
| `edit_log` | `edit_attempt`, `edit_attempt_id` | Always | Its `account_id` stays when the account is erased (a tombstone) |
| `edit_commit` | `edit_commit`, `edit_commit_id` | Always | |
| `app_error` | `error_occurrence`, `error_occurrence_id` | 90 days | `message` and `stack` are scrubbed with the account |
| `job_run`, `cron_run` | unchanged, `job_run_id`, `cron_run_id` | 90 days | `updated_at` when they end |
| `ops_alert` | `operations_alert`, `operations_alert_id` | 90 days after closing | `key` unique among open alerts |
| `webhook_delivery` | unchanged, `webhook_delivery_id` | 14 days | GitHub's `delivery_id` unique |
| `feedback` | unchanged, `feedback_id` | Always | `comment`: direct, scrubbed with the account |
| `inference_usage` | unchanged, `inference_usage_id` | 400 days | `(scope, day)` unique |
| (new) | `erasure_ledger`, `erasure_ledger_id` | Always | Who asked for an erasure, when it was done, rows scrubbed by table |
| `sign_in_link`, `setup_state` | unchanged, `sign_in_link_id`, `setup_state_id` | Until a day after expiry | One-time tokens: no extract view |

### Caches, in the `cache` schema

| Table | New name | Notes |
| --- | --- | --- |
| `ref` | `branch` | One row per active branch |
| `ref_file` | `branch_file` | |
| `blob_parse` | `blob_parse` | |
| `doc_blob`, `blob_text` | `blob_text` | **Decide (3):** the two are both a git object id with its text, so they merge, keeping `fetched_at` for the 14-day clean-up of batch texts |
| `done_item` | `done_item` | Rebuilt from history |
| `event` | `delivery_event` | Rebuilt from history |
| `history_cursor` | `history_cursor` | |
| (new, PM42) | `task_finished` | When each Backlog.md task was finished. **Can't be fully rebuilt** (`specs/backlog-md.md` §3, approved 2026-12-23) |
| `item_inference` | `item_inference` | A model's reading, redone when the item changes |
| `github_budget` | `github_rate_budget` | |
| `stub_subscription` | `stub_subscription` | The development billing provider's store |

## 4. Timestamps and logical deletes (PM89)

- One trigger function, `set_updated_at()`, sets `updated_at = now()` before every update. `make generate`
  checks that every entity, extension and closing record has it. Code stops writing `updated_at`.
- `deleted_at` is null for a live row. Every read of an entity says `deleted_at is null`.
- **Every unique key on a table that is logically deleted is unique among undeleted rows only**: a partial
  unique index `where deleted_at is null`, so a deleted row never blocks making the same thing again. That
  covers `tenant.slug`; both memberships' pairs; `slack_link`'s pair and `slack_user_id`;
  `project.github_repo_id`, since a purged team's repository can be connected again;
  `installation.github_installation_id`, for the same App installed again; `tier_quota`'s pair;
  `feature_flag.key`; and each override's pair. A test fails if a unique constraint or index on such a table
  has no `deleted_at is null` condition. Records and caches are never logically deleted, so their keys stay
  plainly unique: `error_group.fingerprint`, `webhook_delivery`'s `delivery_id`, a token's hash.
- Foreign keys stop cascading deletes (`on delete restrict`), because nothing is deleted any more. A test
  fails if any foreign key to an entity cascades.
- Each of today's hard deletes becomes one of these:

| Today | Becomes |
| --- | --- |
| Removing a member, a project member, a Slack link, an override, a tier quota | `deleted_at = now()` |
| Removing a Slack installation | `deleted_at = now()` and the bot token cleared |
| Deleting an account (`deleteAccount`) | `deleted_at = now()`, then erasure (§7) |
| Purging a deleted team after 30 days (`purgeDeletedTenants`) | Its projects and memberships logically deleted, its caches removed, its audit entries scrubbed of PII. The `tenant` row stays, deleted |
| Purging operational records, webhook deliveries, expired tokens, old batch texts | Unchanged: retention of records and caches |
| The sync replacing branches, files, done items and events | Unchanged: caches |

## 5. Keys and ids (PM91)

### 5.1 In the database

- Keys are `uuid` with the default `uuidv7()`, built into Postgres 18. The schema needs Postgres 18 or later
  and nothing else from the host, so no stand-in function is needed (decision 4).
- Every foreign key is named after the key it points to (`account_id`, `tenant_id`), except where the role
  needs saying: `invited_by_account_id`, `resolved_by_account_id`, `created_by_account_id`.

### 5.2 Outside the database

The canonical form is the uuid. Wherever an id is shown or sent outside the database, it uses a registered
prefix and Crockford base32 (`features.md`, *Identifiers*). Only the canonical form parses, and a wrong prefix
is refused. The pure core gets `formatId(kind, uuid)` and `parseId(kind, text)`.

| Kind | Prefix | Kind | Prefix |
| --- | --- | --- | --- |
| account | `acc` | invitation | `inv` |
| tenant | `ten` | tier | `tie` |
| project | `prj` | error group | `err` |
| installation | `ins` | checkout | `chk` |

### 5.3 Where today's integer ids leave the app

The rebuild starts empty, so no old id resolves afterwards, and nothing translates one. Each place an old id
is carried fails the way an expired one does:

| Where | What carries an id | After the rebuild |
| --- | --- | --- |
| Session cookie (`pm_session`) | The account | No such session: sign in again (decision 5) |
| Email confirm links | The account | "That link has expired" |
| Email unsubscribe links | The account | "That link is no longer valid." The account is gone, so nothing more is sent to it |
| Slack buttons in sent digests | The project | "This message is out of date: use today's" |
| Slack sign-in state, admin URLs, hidden form fields | Team, project, people | Not found. Admin bookmarks stop working |
| Project and item URLs | None: they use the repo name and the backlog id | Unchanged |
| GitHub | GitHub's own ids | Unchanged |

## 6. Shadow logs (PM90)

As `patterns/data-api.md` §1 to §3 and §8, with the logs in a `projectmagic_log` schema:

- `shadow('<table>')`, a migration helper, makes `<table>_log` and its statement-level triggers for every
  entity and extension. The trigger raises if a column is neither logged nor in `log_exclusion`.
  Exclusions are the secrets marked above.
- **The actor:** one helper opens every transaction that changes an entity and calls
  `set_config('app.modified_by', <account_id>, true)`. Work with no person behind it (the sync, the cron,
  a GitHub webhook) leaves it null.
- **Database roles:** owner, runtime, extract and erase, with the role-separation test. The app connects as
  runtime and refuses to start in production as anything stronger.
- Records get `projectmagic_extract` views with explicit columns.
- **As built (phase 1, for Nick to approve with its pull request),** three additions to the pattern:
  - *Bookkeeping isn't logged.* Columns the service writes as it works (sync times and errors, *last seen*, digest
    dates) are registered in `log_exclusion` with that reason, and an update of nothing else writes no row. Otherwise
    each sync would add several rows to `project_log`, and hide the changes people make.
  - *Nor is what the privacy policy says goes when the person removes it:* an email address given for the digest or
    an invitation, and a linked Slack account. A log would keep a copy.
  - *A team's content isn't logged:* `pending_edit`'s `op` and `base`, and `project.config_json`. Git holds it.
- **Phase 2:** the four database roles, the extract views and `extract_cursor`.
- The platform admin gains an Audit page over the logs, by table, row, actor and time: metadata, never a
  team's content.
- **Decide (6):** whether to build the `/data/v1` extraction API now or when a reader exists. Nothing reads
  it yet, so the proposal is to build the logs, roles, views and cursor table now and the HTTP API later, as
  its own item.

## 7. Erasure

- An account becomes a tombstone. The row stays, so edit attempts, audit entries and memberships still
  join. `name` becomes "Deleted person". `github_login`, `github_id`, `login_email`, the refresh token, its
  `account_email` row and its Slack links are cleared. Its feedback comments and error messages
  that name it are scrubbed. The check that an account has a login or an email allows a tombstone.
- The scrub covers base and log rows, writes an `op = 'X'` log row for each scrubbed row, and records
  an `erasure_ledger` row: who asked, when, and what.
- **As built:** the account itself is cleared at once, as PM89 did, and `erasure_ledger` is the queue as well as
  the record. The daily job runs `erase_account` as the schema's owner until phase 2 adds the erase role. An
  `installation` made on a personal GitHub account keeps that account's login: it is the team's connection.
- **Decide (7):** the standard runs scrubs only from a break-glass command, under the erase role. Project
  Magic lets people delete their own account. The proposal: deleting an account sets `deleted_at` and signs
  them out at once, and queues an erasure. A daily job running as the erase role carries it out, and an
  operator can also run it by hand (`make erase`). The alternative is for an operator to carry out each
  erasure.

## 8. Rebuilding the schema

Nick decided on 2026-12-18 (PR #173) that production is rebuilt empty rather than migrated. It holds
nothing that can't be made again: people sign up, make their teams and connect GitHub again, and the
caches refill from git. This is recorded in `PROGRESS.md`.

- **PM91 is the rebuild.** It deletes `migrations/001_initial.sql` to `023_slack_app.sql` and writes a new
  baseline starting at `001`, in the final shape: the names of §3, the keys of §5, the cache schema, and
  §4's timestamps, `set_updated_at()`, `deleted_at`, partial unique indexes and non-cascading foreign
  keys. Writing PM89's columns into an old schema first only to rewrite it would be wasted.
- **PM89** then changes the code: hard deletes become logical, reads leave deleted rows out, and deleting
  an account makes a tombstone.
- **PM90** adds the shadow logs, roles and views as the next migrations, `002` onwards.
- **From the rebuild on, migrations are forward-only again**, as the standard says. The baseline is not
  edited after it ships.
- **The switch:** a new empty Postgres 18 database, `make migrate`, then deploy PM91's
  build pointing at it. Every local and test database is rebuilt the same way. There is no data move, no rehearsal against a copy of production and no maintenance window.
- Nick is the only user, so the rebuild costs one sign-up, one team and connecting GitHub again.

## 9. What this changes for the items

- **PM91:** the rebuild: §3's names, §4's schema, §5 and the cache schema, and the code that follows
  (`spec.md` §8 and the routes' params). **PM89:** §4's code. **PM90:** §6, §7 and the Audit page.
- The epic's order changes from PM89, PM90, PM91 to **PM91, PM89, PM90**: the schema is made once, in its
  final shape, and the logs are made with the final names and keys (`patterns/data-api.md` §7).

## 10. Decisions, approved by Nick on 2026-12-18

1. Caches in their own `cache` schema, outside the entity rules, recorded as a departure (§2).
2. A committed or discarded pending edit is logically deleted (§3).
3. `doc_blob` and `blob_text` merge into one cache (§3).
4. Postgres 18 before PM91, for its built-in `uuidv7()` (§5.1). Settled: production is on Postgres 18.
   The design assumes nothing about who hosts it.
5. Everyone signs in again once at the key switch (§5.3). With the empty rebuild there is no alternative.
6. Build the shadow logs, roles and extract views now, and the `/data/v1` HTTP API when something reads it
   (§6).
7. Deleting your own account queues an erasure that a daily job under the erase role carries out (§7).
8. A short maintenance window for PM91, rather than dual keys over several releases. Overtaken: production
   is rebuilt empty, with the old migrations deleted and numbering starting at 1 again (§8).

Not decided here: the standard's proposed person model (`patterns/person.md`) puts names and addresses on
`person` and `contact_point`. It is still a proposal, so this design keeps them on `account` and
`account_email`, classified, and moving them can be done once the model is decided.
