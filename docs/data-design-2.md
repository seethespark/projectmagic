# Data design: settings, the Insights API and the communication log (PM94, PM96, PM99)

**Status: approved by Nick on 2026-12-22**, with its ten decisions (§5), on PR #194. The standard asks for a person's review of the data design before a migration is
written (`standards.md` §3). These three items each need new tables, so they are designed together, on the rules of
`docs/data-design.md`: UUIDv7 keys named after their table, timestamps by trigger, logical deletes, and a shadow log
or a registered reason for none (PM90). §5 lists what was decided.

## 1. Settings (PM94)

`setting` replaces `platform_setting`. It is an **entity**, keyed by name because code refers to it by name.

| Column | Type | Notes |
| --- | --- | --- |
| `setting_id` | uuid, key | |
| `name` | text, unique among undeleted | Dotted, as declared in code: `slack.client_secret` |
| `value_encrypted` | text, null | AES-256-GCM under the settings key, for every setting, secret or not. Null is not set |
| `updated_by_account_id` | uuid, null | Null when the value came from the environment (below) |

- **Never deleted.** Clearing a setting sets its value to null and keeps its row, so its first value is never copied in
  again (below).
- **Shadow log:** yes, without `value_encrypted` (excluded: secret). The log says who changed which setting and when.
- **Declared in code**, by the module that reads it: a kind (`text`, `secret`, `number`, `choice`, `address`, `object`), a
  default, and message ids for its name and help. The value is JSON inside the encryption, so a number or an object
  comes back as one, and the declaration checks it. A declared setting with no row gets one, insert-only.
- **Read** from a snapshot of every setting, loaded with the first request on an instance and refreshed after three
  minutes. A failed refresh keeps the last good one, and is recorded.
- **A feature is on or off by a setting of its own** (`slack.on`), refused until what it needs is set. Today a feature
  is on when its variables happen to be there, which is how production's Slack came to be off with nothing saying so
  on 2026-12-22.

**What stays in the environment:** `DATABASE_URL`, `TOKEN_ENCRYPTION_KEY` (the settings key), `VERCEL_ENV` (the
environment's name) and `CRON_SECRET`. The last is a departure to record: Vercel sends the cron's secret from that
variable and from nowhere else.

**Moving, and the first sign-in.** Entering the GitHub sign-in values needs an admin, and an admin needs GitHub sign-in.
So the first value is copied from the setting's old variable, **in the same insert that makes its row, and never
into a row that exists**. Clearing a setting therefore leaves it clear, whatever variables are still there. That moves
production with nothing typed: deploy, migrate, check *Admin → Settings*, then remove the variables. A new installation
sets its first values the same way, or with `make setting NAME=github.client_id`, which reads the value from standard
input.

- **When:** migrations run after a deploy, so rows are made by the first load of the settings that finds the table, not
  strictly at boot. Until then the code reads the variables and `platform_setting`, as now.
- **Where:** only when `VERCEL_ENV` is `production` or unset. A preview that can reach production's database reads its
  settings but makes no rows, as a row it made would hold the preview's value, or none, for good.
- **The on/off settings start as they are now.** `slack.on`, `email.on`, `inference.on` and `billing.on` get their first
  value from the check that decides it today, such as `emailOn()`, so the first deploy turns nothing off or on. With no
  variables, each starts off.
- **`platform_setting`'s three values move the same way:** `signup`, `alerts` and `default_tier` are copied from their old
  rows when their new rows are made, by the app and not the migration, as only the app holds the key. `signup` is a
  `choice`, `alerts` an `object`, and `default_tier` a `text` holding the tier's id. Three queries read `default_tier`
  inside SQL today; an encrypted value can't be, so the app reads it first and passes it in. Once the new table exists
  only it is written, and a later migration drops the old one.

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
| `invitation_id` | uuid, null | For an `invitation`, so its address can be cleared when it closes |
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
- **An address is kept no longer than the privacy policy says,** so `recipient`, `subject` and `error` are cleared, and
  the rest of the row stays:
  - when an invitation closes, whether accepted, withdrawn or 14 days old. `clear_lapsed_invitations()` does it for the
    ones nobody accepted, so someone who never had an account is covered.
  - when a person removes or changes their address, or unlinks Slack, in the same transaction.
- **A `sign_in` row always has its account.** A link is only sent to an address an account signs in with; for any other
  nothing is sent and no row is written, as a row would keep a stranger's address. So removal and erasure reach them all.
- **A deleted team's rows are removed** by its 30-day purge. The privacy policy gains a line for this log in PM99.
- **Erasure** (PM90's `erase_account`) clears `recipient`, `subject`, `body` and `error` on the account's rows and any sent
  to its addresses. An alert goes to a shared channel and belongs to no account, yet can quote an error that names
  someone, so any row whose words name the person is cleared too, with the check `error_occurrence` already gets.
- **Shown** on *Admin → Support*: kind, channel, team, when, outcome. The recipient is masked (`d…@example.com`).

## 3. Service accounts and tokens (PM96)

`service_account` is an **entity**, with a shadow log: an agent's name to the service, made by a platform admin.

| Column | Type | Notes |
| --- | --- | --- |
| `service_account_id` | uuid, key | |
| `name` | text, unique among undeleted | Such as `weekly-triage` |
| `permissions` | text[] | Only `insights.read` exists. A constraint refuses anything else |
| `created_by_account_id` | uuid | |

`service_account_token` is an **entity**, with a shadow log that leaves out `token_hash`.

| Column | Type | Notes |
| --- | --- | --- |
| `service_account_token_id` | uuid, key | |
| `service_account_id` | uuid | One live token each: making another ends the first after a day, so an agent can change over |
| `token_hash` | text, unique | SHA-256. The token (`pmi_…`) is shown once, when made |
| `expires_at` | timestamptz | 90 days at most, by a constraint |
| `last_used_on` | date, null | Bookkeeping, not logged |

`insights_request` is a **record**, kept 400 days: `service_account_id`, `endpoint`, `parameters_json`, `status`,
`row_count`, `created_at`. It is written before the answer is sent; an answer that can't be recorded isn't given.

## 4. What the Insights API reads (PM96, PM97)

`feature_event_day` is a **record**: `event`, `day`, `outcome`, `count`, unique together, with `updated_at` as the day's
count grows. A feature adds one with `countEvent('item.accepted', 'slack')`. It holds no person, team or project, so
nothing can be worked back from it. Kept 400 days, so a month can be compared with the same one last year.

`deploy` is a **record**: `version` (unique), `built_at`, `first_seen_at`. Written by the first request a new build
answers, so nothing has to call Vercel. Kept 400 days, to match the counts it explains.

| Endpoint | From | Suppressed |
| --- | --- | --- |
| `feedback` | `feedback`: scores by page, build and week; comments with names, addresses and numbers redacted | Score groups under 5. A comment is given with no page or time closer than the week |
| `errors` | `error_group` and `error_occurrence`: fingerprint, route pattern, count, first and last seen, build. **No message**, as logins, addresses and repository names turn up in them | Nothing: small counts are given (§5) |
| `events` | `feature_event_day` | Counts under 5 are given as `<5` |
| `jobs` | `job_run`, `cron_run`: by kind, outcome and day | Nothing: small counts are given (§5), with no team, project or error text |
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
9. **`errors` and `jobs` give counts under 5,** which departs from `standards.md` §6. A fault seen once is the one worth
   finding, and neither says whose it was (§4). *Proposed: yes, recorded as a departure.*
10. **`errors` gives no message** (§4), so an agent has the route and fingerprint, and a person opens the error in
    *Operations* for the rest. *Proposed: yes. It is also what the standard lists.*

## 6. Order

PM94 first, as PM99's sender and PM96's switch are settings. Then PM99, then PM96 with PM97's events. Each is its own
pull request with its own migration, after PM90's `002`.
