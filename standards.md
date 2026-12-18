<!-- Copied from seethespark/standards at v0.1.0: https://github.com/seethespark/standards/blob/v0.1.0/standards.md
     Do not edit here. Propose changes upstream, then run `make standards`. -->

# See The Spark development standards

**Version 0.1.0** · source: [seethespark/standards](https://github.com/seethespark/standards)

Spec first, agents build, people accept. A written spec decides the design. Agents build it one backlog item
at a time, each in its own branch and PR. A person signs off before anything counts as done. The repo's files
hold all of it, so people, agents and Project Magic all read the same thing.

**How to use this file.** It is copied into each repo and imported by the first line of `AGENTS.md`
(`@standards.md`). The repo's `AGENTS.md` adds its own rules after it. Treat every **must** as a rule. A repo
that departs from one records the decision and the reason in `PROGRESS.md`; a comment in code is not enough.
Never edit this copy in place: propose the change upstream and refresh with `make standards`.

## 1. The lifecycle

```mermaid
flowchart LR
  Define["Define<br/>intent.md"] --> Design["Design<br/>spec.md"]:::person
  Design --> Develop["Develop<br/>backlog.md"] --> Test["Test<br/>PR evidence"]
  Test --> Deploy["Deploy<br/>marked built"] --> Accept["Accept<br/>person checks"]:::person
  Accept --> Observe["Observe<br/>Insights API"] -- "findings to bugs.md" --> Define
  classDef person stroke-width:3px
```

Define and Design happen once per product or major version. Develop to Accept repeats for every backlog
item, with many items running at once in separate worktrees. The two thick-bordered stages are gates only a
person can pass.

Each stage leaves a file behind. The next stage must not start until the gate is met.

| Stage | Artefact | Who | Exit gate |
| --- | --- | --- | --- |
| 1 Brief | `intent.md`: written by a person, never edited by an agent | Person | The problem, the first user and what is out of scope are written down |
| 2 Discovery | `discovery.md`, retired when done. Use the `/grill-me` skill liberally. | Person + agent | Every open decision is settled and moved into the spec |
| 3 Spec | `spec.md` (+ `docs/architecture.md`, `docs/data-design.md` on larger builds) | Agent drafts, person decides | Someone with the spec and no code could rebuild the same system. Open questions are listed. |
| 4 Spike | `spikes/<name>/RESULT.md` | Agent | Each risky unknown has an answer. The spike code is thrown away. |
| 5 Plan | `PROGRESS.md` task table, `backlog.md` items | Agent proposes, person orders | Every item has an id, a size, `For:` and `Plan:` |
| 6 Build | Branch, tests, code, `specs/<feature>.md` | Agent | Tests are written first and `make lint test` passes on the developer's machine |
| 6.1 Sub-agent build | Tests, code, `specs/<feature>.md` | Lower-cost agent | The sub-agent has built from the feature spec. The parent agent has signed off the build. |
| 7 Review | A PR containing `Backlog:` and the test evidence | AI reviewer, then a person | No unresolved review findings. Any schema change has a person's approval. |
| 8 Ship | Merge to `main`, then a deploy | CI/CD | Main is green. The item is marked `built`. |
| 9 Accept | The item is removed from `backlog.md` | Person | A person has checked it in the running product |
| 10 Learn | Insights API triage, delivery metrics in Project Magic | Person | The success signal has been checked. Production findings are filed. Divergences are folded back into `spec.md`. |

## 2. Repo files

Every repo must start with these:

| File | Holds |
| --- | --- |
| `intent.md` | What the person wants and why. Agents never edit it. |
| `README.md` | How to run it |
| `spec.md` | The design. Authoritative where anything disagrees with it. |
| `AGENTS.md` | Rules for agents: `@standards.md`, then the repo's own. `CLAUDE.md` contains only `@AGENTS.md`. |
| `standards.md` | This file, pinned by version |
| `PROGRESS.md` | The plan table and a log of where the build departed from the spec |
| `backlog.md`, `bugs.md` | The work, in Project Magic format |
| `.projectmagic.yml` | The id prefix and settings |
| `PR-REVIEW.md` | Configuration for the AI reviewer |
| `Makefile` | `dev`, `test`, `test-e2e`, `lint`, `generate`, `migrate`, `seed`, `standards` |
| `graph.md` | When the project shares interfaces: what it provides, what it depends on, and in which repos |

**Default stack** (change it with a recorded decision): Go (stdlib `net/http`, pgx) behind SvelteKit 2 /
Svelte 5 using the BFF pattern, so the browser only talks to SvelteKit. PostgreSQL 18. Vercel + Neon. Use Rust
only where performance or the runtime needs it. Use WASM for engines shared between browser and server.

## 3. Engineering rules

**Data**
- Every table must have `created_at` and `deleted_at`. Every table that can change also has `updated_at`,
  set by a trigger, never by code.
- Deletes are logical only. PII is obfuscated on delete.
- Every entity table has a shadow log table (`<table>_log`) filled by a trigger.
- Table and view names are semantically descriptive and precise. Names are full words, not abbreviations.
- Keys are UUIDv7 named after their table (`account_id`, not `id`).
- Migrations are plain SQL and only go forward. The data design is reviewed by a person before the migration
  is written.

**Code**
- Every error that crosses a boundary has a stable registered code. User-facing words come from a message
  catalogue (en-GB default). Components hold no user-facing string literals.
- Settings live in the database. About five environment variables are allowed: env name, database URL,
  settings key, API URL and API key.
- Decisions are pure functions kept apart from I/O. Generated files are never edited by hand: run
  `make generate`.

**Testing**
- Write the test first. Every bug fix starts with a test that reproduces it.
- Store conformance suites run against both the memory and Postgres implementations, one schema per test.
- Handlers are tested through the real router. Playwright covers the main journeys. Engines get golden and
  property tests.
- CI never calls a live model. Tests replay recorded transcripts.

**Security**
- Each feature spec has a STRIDE section.
- Every route declares its permission. Tests for tenant isolation and non-disclosure ship with the change.
- `gitleaks` runs before every commit and in CI. Secrets are never committed. Logs never contain secrets or
  data values.

## 4. Sharing across projects

- Share the contract, not the code. A cross-cutting piece is a spec plus a conformance test suite: shadow
  logs, error codes, settings, the Insights API.
- Reference code is copied into each repo, and the repo owns it from then on. Client deliverables never
  depend on a private shared module.
- A shared library is allowed only for security-critical code that must be fixed everywhere at once, such as
  password hashing, sessions and token checks. It must stay small and be published, not private.
- Projects describe their shared interfaces and cross-project dependencies in `graph.md`, so other projects
  can see how they link.

## 5. Working as an agent

An agent's whole brief is in the repo. If you have a question the repo cannot answer, the answer belongs in
the spec: ask, then record it there.

- **Read in this order:** `AGENTS.md` (which includes this file), the relevant section of `spec.md`,
  `PROGRESS.md`, then the item.
- **Pick only items for you:** `For:` names you, a path above you, or no one. `agent.claude.sonnet` takes
  well-specified work; `agent.claude.opus` takes design, security, concurrency and data design. If an item is
  harder than its assignment, say so in the item and reassign it.
- **Sync first.** `git fetch` and merge `origin/main` before reading or changing the backlog: Project Magic
  edits it on `main`.
- **One item, one worktree:** `git worktree add ../<repo>-<id> -b <type>/<id>-<slug> origin/main`. Set the
  item `in progress` with its `Branch:` and push straight away. Stage files by name. Never push to `main`.
  Never use the branch name `projectmagic`.
- **Delegate well-specified pieces** to a lower-cost sub-agent working from the feature spec, then review and
  sign off its work before it goes into your PR (stage 6.1).
- **Every PR body names its work:** `Backlog:`, `Plan:`, `Bug: production|preview|development` where it
  applies, and what ran locally and passed.
- **Talk through the item.** Read `#### Comments` and act on them. Reply as `agent.<maker>.<family>, <date>`.
  When blocked, set `Waiting:` and hand the item to a person with `For:`.

Item status runs `todo` → `in progress` → `in review` → `built` → `done` (removed from the backlog), with
`blocked` off `in progress`. Only a person moves an item out of `built`. Count the items waiting there each
week: that number shows how far behind acceptance has fallen.

## 6. Feedback from production

Every application exposes a read-only Insights API. Agents read production through it and nothing else.

| Endpoint | Returns |
| --- | --- |
| `/insights/v1/feedback` | Score trend, and comments with names, emails and numbers redacted, by page and build |
| `/insights/v1/errors` | Error groups by fingerprint: route, count, first and last seen, build |
| `/insights/v1/events` | Daily counts for each feature event and funnel step |
| `/insights/v1/jobs` | Background job and cron outcomes, and SLO burn |
| `/insights/v1/deploys` | Each build's time and commit, so every signal ties back to a change |

- Only counts and metadata cross it: pseudonymous user ids, free text redacted, groups under 5 suppressed,
  every call audited.
- Access is a service-account token with `insights.read` only, one per agent, expiring after 90 days. Agents
  never hold database credentials, raw rows or shadow-log data.
- Hosting-platform signals (deploys, platform errors) are fed into the app's own store, so they cross the same
  boundary.
- Every feature spec names its success signal: the event or count that shows it worked.
- Weekly triage: a scheduled agent reads the API, files bugs with `Found: production`, `Raised:` and an
  evidence link, and proposes backlog items `For: person`. It never changes code.

## 7. Definition of done

An item is done only when a person has accepted it. Before that, all of these must hold:

1. Tests were written first and pass locally. The PR body says which ran.
2. `spec.md` or the feature sub-spec matches what was built. Any divergence is logged in `PROGRESS.md`.
3. New tables have a shadow log, PII classes and an approved data design.
4. Every new string has an error code or message key. The feature sends its success signal, and it shows up
   in the Insights API.
5. The AI review has no open findings. Any security, isolation or schema change has a person's sign-off.
6. The change is merged, deployed and marked `built`, with `For:` set to the person who will check it.
7. That person has checked it, and the item has been removed from `backlog.md`.
