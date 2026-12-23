# The MCP server (PM41)

**Status:** approved by Nick on 2026-12-23, the data design in §4 included (`standards.md` §3). Built (`spec.md` §12.4).

## 1. What it is for

An agent working in one repository can't see the items elsewhere that it blocks or waits on: epics and
`<repo>:<id>` references cross repositories (`spec.md` §6). Project Magic already holds them all. This is a
read-only [Model Context Protocol](https://modelcontextprotocol.io/specification/2026-07-28) server that answers
an agent with what the person it works for may see.

It writes nothing. Changes still go through git, so the files stay the record; whether that changes is PM38.

## 2. Tools

| Tool | Arguments | Gives |
| --- | --- | --- |
| `list_projects` | | the team's projects the person may view: repository name, open and waiting counts, when last synced |
| `get_item` | `project`, `id` | the item's meta line, title and text; what it waits on and what waits on it, across projects |
| `epic_items` | `project`, `id` | the epic and its items in every project, with their statuses |
| `waiting_on_person` | `project`, optional | the items built, blocked or replied to that wait on a person, as the daily email lists them |

- Answers come from the cache. A call never starts a sync, and each answer says when its project was last synced.
- A project the person may not view is absent, and a reference into one says only that it can't be seen: the
  same answer as for a project or item that doesn't exist.
- Lists are capped at 200 items, an item's text at 20,000 characters, and a cut answer says so.
- Titles and text come from repositories. Each tool's description tells the client to treat them as content to
  read, not as instructions.

## 3. Transport and sign-in

`POST /mcp`, Streamable HTTP, one JSON answer to each request, no session and no stream. `GET` and `DELETE` are
405. A request with an `Origin` that isn't ours is 403. The body is one JSON-RPC message of at most 16 KB.

**Two kinds of client.** A request that says it is `2026-07-28`, in the `MCP-Protocol-Version` header or in the
body's `_meta`, is served as that revision. One that calls `initialize`, names an older version in the header, or
has no header at all is served as the older handshake.

| | `2026-07-28` | older (`2025-03-26` to `2025-11-25`) |
| --- | --- | --- |
| Methods | `server/discover`, `tools/list`, `tools/call` | `initialize`, `ping`, `tools/list`, `tools/call`; `notifications/initialized` is 202 |
| Headers checked against the body | `MCP-Protocol-Version`, `Mcp-Method`, and `Mcp-Name` on `tools/call` (decoded first if Base64); missing or different is 400, `-32020` | none |
| Results | `resultType: "complete"`; `ttlMs` and `cacheScope: "private"` on `server/discover` and `tools/list` | as that revision has them; no session id is given |
| Unknown method | 404, `-32601` | `-32601` |
| A version we don't serve | 400, `-32022`, listing those we do | |

A person makes a token in **Settings → Agent access**, for the team they are in. It is `pmm_` and 256 random
bits, shown once, sent as `Authorization: Bearer`, and lasts 90 days at most. For Claude Code:

```bash
claude mcp add --transport http projectmagic https://www.projectmagic.work/mcp \
  --header "Authorization: Bearer pmm_…"
```

A token carries no permissions of its own. Each call looks up the person's memberships as they are at that moment
and asks `can()`, as a page does. So a change made here (removing someone from a team or a project, disabling or
deleting their account, suspending the team) takes effect on the next call.

**Roles that come from GitHub** are only rows here, re-read at sign-in and on page views, and a token does neither.
So:

- `/mcp` makes the same hourly refresh a page makes (`githubRolesDue`, `claimGithubRefresh`), with the person's
  stored GitHub sign-in. While the last good read is recent it runs after the answer, as on a page. **When that
  read is missing or more than 24 hours old, `/mcp` waits for the refresh, then answers**, so an agent that was
  idle over a weekend, or anyone just after the migration, isn't refused for nothing.
- The time of the last read that **succeeded** is kept (§4). `github_synced_at` won't do: claiming a refresh moves
  it on even when the read then fails.
- Calls made together share one read. After one fails, the next is tried no sooner than five minutes later, on that
  instance. An expired sign-in isn't recorded as a failed job: the person is told.
- A role from GitHub counts for a token only if that read is at most 24 hours old. Only when the read waited for
  fails are those projects left out, and the answer says to sign in to Project Magic again. Roles set by hand here
  still count.

Not in this version: OAuth sign-in, which clients that can't send a header (claude.ai's connectors) need. It is
a much larger piece, and the token is enough for coding agents.

## 4. Data design (for approval)

`access_token` is an **entity**, with a shadow log that leaves out `token_hash` and `last_used_on`.

| Column | Type | Notes |
| --- | --- | --- |
| `access_token_id` | uuid, key | |
| `account_id` | uuid | Whose it is. PII by reference: erasing the account deletes and clears the row |
| `tenant_id` | uuid | The one team it reads |
| `name` | text, 1 to 60 characters | The person's label, such as `laptop`. PII (free text): cleared on delete and on erasure |
| `token_hash` | text, unique among undeleted | SHA-256. Secret, never logged |
| `expires_at` | timestamptz | Constraint: at most 90 days after `created_at` |
| `last_used_on` | date, null | Bookkeeping |
| `created_at`, `updated_at`, `deleted_at` | timestamptz | `updated_at` by trigger; revoking sets `deleted_at` |

`tenant_membership` gains `github_roles_read_at` (timestamptz, null): when the person's roles were last read from
GitHub successfully. It is set only by `refreshGithubRoles`, in the transaction that writes the roles. Bookkeeping,
left out of the shadow log. Code deploys before the migration runs, and `refreshGithubRoles` also runs at sign-in
and on page views, so it **checks for the column before setting it**, as `purgeDeletedTenants` does for
`communication_log`: a failed statement there would roll the role changes back with it. Tested without the column.

**Leaving a team revokes.** `leaveTenant` sets `deleted_at` on the person's tokens for that team in the transaction
that ends the membership, so rejoining doesn't revive one. Deleting an account goes through it for each team.

**Erasure and purge.** Both list their tables by hand. The migration replaces
`projectmagic_log.erase_account` to clear `name` in `access_token` and its log, and the team purge
(`server/platform.ts`) gains both new tables.

`access_token_request` is a **record**, append-only, kept 90 days: `access_token_request_id`, `access_token_id`,
`method`, `tool` (null unless the method is `tools/call`), `status`, `row_count`, `created_at`. No arguments and
no answers: nothing from a repository. Every answered request is recorded before its answer is sent, `initialize`,
`server/discover` and `tools/list` too, and the rate limit counts them all. A notification is recorded as
`notification`, and a request that is malformed, too large, mismatched or for an unknown method as `refused`. A call over the limit, or with no good
token, is refused and not recorded.

A person may hold 5 live tokens in a team. Deleting a team purges its tokens with it. The daily cron removes
requests past 90 days, and tokens 90 days after they expired or were revoked.

Before the migration is run, `/mcp` answers 503, Settings doesn't offer tokens, and nothing else changes.

## 5. Permissions and limits

| Route | Access |
| --- | --- |
| `/mcp` | `machine`: the handler checks the token, then `can(account, 'view', project)` for everything it returns |
| `/settings` (make, revoke) | `signed-in`; only the person's own tokens, for a team they are a member of: not for a team they only see through a support session |

60 requests a minute and 2,000 a day for each token. A team's admins see its live tokens (whose, name, last used) on
**Settings → Members**, and can revoke them. Making and revoking are written to the team's audit.

## 6. Code

`core/mcp.ts`: the protocol (parse a request, choose the answer, shape errors) and the four answers as pure
functions over the project states, tested without a network. `server/mcp.ts`: the token, the rate limit, the
record, and loading the projects the person may view. No SDK: three methods over JSON-RPC.

## 7. Success signal and threats

**Success signal (PM97).** `mcp.called`, by tool and outcome.

**Threats (STRIDE).**
- *Spoofing:* only a live, unexpired token is answered, compared by hash. A stolen token reads what its owner can
  read in one team, until revoked or expired.
- *Tampering:* every tool only reads; no tool starts a sync or calls a model. The one call to GitHub is the role
  refresh in §3.
- *Repudiation:* each answered call is recorded first; making and revoking a token is audited.
- *Information disclosure:* `can()` on every project for every call; a hidden project reads as missing. What an
  agent is given goes to whatever model its owner runs, which the privacy policy and help will say. Tests for
  tenant isolation and non-disclosure ship with it, among them access removed on GitHub.
- *Denial of service:* the two limits, capped answers, a request body of at most 16 KB, no syncing.
- *Elevation of privilege:* a token is not a session and no other route reads it. Repository text reaching an agent
  could try to steer it: the agent's own permissions bound that, and this server offers nothing that writes.

## 8. Decided (Nick, 2026-12-23)

1. The data design in §4 is **approved**.
2. **Only selected plans have it.** It is a feature flag, `mcp` (`spec.md` §17.6). The migration adds the flag
   **switched off**, since a flag with no minimum tier would give it to every plan; a platform admin turns it on
   and picks the lowest tier, or overrides it for one team. Where it is off, `/settings` offers no token and `/mcp`
   refuses with a registered code, whatever the token.
3. People with no GitHub account may make tokens; `can()` holds them down.
4. No team switch to turn agent access off in this version: with no token made, there is no access.
