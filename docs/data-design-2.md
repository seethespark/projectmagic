# Data design: settings, the Insights API and the communication log (PM94, PM96, PM99)

**Status: for Nick to approve.** The standard asks for a person's review of the data design before a migration is
written (`standards.md` §3). These three items each need new tables, so they are designed together, on the rules of
`docs/data-design.md`: UUIDv7 keys named after their table, timestamps by trigger, logical deletes, and a shadow log
or a registered reason for none (PM90). §5 lists what to decide, each with a proposal.

## 1. Settings (PM94)

`setting` replaces `platform_setting`. It is an **entity**, keyed by name because code refers to it by name.

| Column | Type | Notes |
| --- | --- | --- |
| `setting_id` | uuid, key | |
| `name` | text, unique among undeleted | Dotted, as declared in code: `slack.client_secret` |
| `value_encrypted` | text, null | AES-256-GCM under the settings key, for every setting, secret or not. Null is not set |
| `updated_by_account_id` | uuid, null | Null when the value came from the environment (below) |

- **Shadow log:** yes, without `value_encrypted` (excluded: secret). The log says who changed which setting and when.
- **Declared in code**, by the module that reads it: a kind (`text`, `secret`, `number`, `choice`, `address`), a
  default, and message ids for its name and help. At boot, a declared setting with no row gets one, insert-only.
- **Read** from a snapshot of every setting, loaded with the first request on an instance and refreshed after three
  minutes. A failed refresh keeps the last good one, and is recorded.
- **A feature is on or off by a setting of its own** (`slack.on`), refused until what it needs is set. Today a feature
  is on when its variables happen to be there, which is how production's Slack came to be off with nothing saying so
  on 2026-12-22.

**What stays in the environment:** `DATABASE_URL`, `TOKEN_ENCRYPTION_KEY` (the settings key), `VERCEL_ENV` (the
environment's name) and `CRON_SECRET`. The last is a departure to record: Vercel sends the cron's secret from that
variable and from nowhere else.

**Moving, and the first sign-in.** Entering the GitHub sign-in values needs an admin, and an admin needs GitHub sign-in.
So when a declared setting has no value and its old variable is set, boot copies the variable in, once. That moves
production with nothing typed: deploy, check *Admin → Settings*, then remove the variables. A new installation sets its
first values the same way, or with `make setting NAME=github.client_id` which reads the value from standard input.

## 2. The communication log (PM99)

`communication_log` is a **record** in kind (what was sent), so it has no shadow log. The name is the standard's; it
isn't one of PM90's logs, which live in their own schema.

| Column | Type | Notes |
| --- | --- | --- |
| `communication_log_id` | uuid, key | |
| `kind` | text | Declared in code: `sign_in`, `invitation`, `email_confirm`, `daily_email`, `daily_slack`, `slack_reply`, `team_digest`, `alert` |
| `category` | text | `operational` or `internal`, from the kind. Sets how long it is kept |
| `channel` | text | `email` or `slack` |
| `account_id`, `tenant_id` | uuid, null | Whose it is, where known |
| `recipient` | text, null | PII, direct: the address or Slack user |
| `subject`, `body` | text, null | The words sent. Null for a kind that carries a credential |
| `outcome` | text | `sending`, `sent`, `refused`, `failed` or `not set up` |
| `error` | text, null | Redacted, as errors are (BUG20) |
| `created_at`, `updated_at` | | Written before sending, and closed after |

- **Kept** 400 days (`operational`) or 90 (`internal`: alerts). The daily tidy removes older rows.
- **Never a credential.** `sign_in`, `invitation` and `email_confirm` hold a link that signs in or joins, so their body
  isn't stored, and a test sends each and searches the row for its token.
- **Bodies that quote a repository aren't stored either** (`daily_email`, `daily_slack`, `slack_reply`, `team_digest`):
  they list a team's items, and platform admins see metadata, never content. The number of items is kept in the subject.
  So in practice only an alert's body is stored.
- **Erasure** (PM90's `erase_account`) clears `recipient`, `subject` and `error` on the account's rows and any sent to its
  addresses.
- **Shown** on *Admin → Support*: kind, channel, team, when, outcome. The recipient is masked (`d…@example.com`).

## 3. Service accounts and tokens (PM96)

`service_account` is an **entity**, with a shadow log: an agent's name to the service, made by a platform admin.

| Column | Type | Notes |
| --- | --- | --- |
| `service_account_id` | uuid, key | |
| `name` | text, unique among undeleted | Such as `weekly-triage` |
| `permissions` | text[] | Only `insights.read` exists. A constraint refuses anything else |
| `created_by_account_id` | uuid | |

`service_token` is an **entity**, with a shadow log that leaves out `token_hash`.

| Column | Type | Notes |
| --- | --- | --- |
| `service_token_id` | uuid, key | |
| `service_account_id` | uuid | One live token each: making another ends the first after a day, so an agent can change over |
| `token_hash` | text, unique | SHA-256. The token (`pmi_…`) is shown once, when made |
| `expires_at` | timestamptz | 90 days at most, by a constraint |
| `last_used_on` | date, null | Bookkeeping, not logged |

`insights_request` is a **record**, kept 400 days: `service_account_id`, `endpoint`, `parameters_json`, `status`,
`row_count`, `created_at`. It is written before the answer is sent; an answer that can't be recorded isn't given.

## 4. What the Insights API reads (PM96, PM97)

`feature_event_day` is a **record**: `event`, `day`, `outcome`, `count`, unique together, with `updated_at` as the day's
count grows. A feature adds one with `countEvent('item.accepted', 'slack')`. It holds no person, team or project, so
nothing can be worked back from it.

`deploy` is a **record**: `version` (unique), `built_at`, `first_seen_at`. Written by the first request a new build
answers, so nothing has to call Vercel.

| Endpoint | From | Suppressed |
| --- | --- | --- |
| `feedback` | `feedback`: scores by page, build and week; comments with names, addresses and numbers redacted | Score groups under 5. A comment is given with no page or time closer than the week |
| `errors` | `error_group`: fingerprint, route, redacted message, counts, build | Nothing: no people in it |
| `events` | `feature_event_day` | Counts under 5 are given as `<5` |
| `jobs` | `job_run`, `cron_run`: by kind, outcome and day | Nothing: no team or project is given |
| `deploys` | `deploy` | Nothing |

**Vercel's own platform errors** aren't in this: reading them needs a Vercel token held by the app. §5 asks.

## 5. To decide

1. **Settings are copied from the environment once, at boot,** so nothing has to be typed (§1). *Proposed: yes.*
2. **`CRON_SECRET` stays in the environment,** recorded as a departure (§1). *Proposed: yes, as Vercel allows no other way.*
3. **Each feature gets its own on/off setting** rather than being on when its values are present (§1). *Proposed: yes.*
4. **Email and Slack bodies aren't stored** where they hold a credential or a team's content (§2), which is stricter than
   the standard, as it forbids only credentials. *Proposed: yes.*
5. **Slack messages go in the same log** as email (§2), as PM99 says. *Proposed: yes, including failures to reach Slack.*
6. **An Insights token lasts 90 days,** with a day's overlap when it is replaced (§3). *Proposed: yes.*
7. **Counts of features hold no team,** so the API can say how often something is used, not by how many teams (§4).
   *Proposed: yes to start with. Counting teams needs a row for each team and day, and care with small numbers.*
8. **Vercel's platform errors wait** for a later item (§4), since the app records its own errors already.
   *Proposed: wait.*

## 6. Order

PM94 first, as PM99's sender and PM96's switch are settings. Then PM99, then PM96 with PM97's events. Each is its own
pull request with its own migration, after PM90's `002`.
