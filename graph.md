# Interfaces

What Project Magic shares with other projects (`standards.md` §4). Each entry names its contract.

## Provides

| Interface | Used by | Contract |
| --- | --- | --- |
| The backlog format: `backlog.md`, `bugs.md`, `epics.md`, `PROGRESS.md` and `.projectmagic.yml` | Every repository the GitHub App is installed on, and the agents working in them | `specs/conventions.md`; `spec.md` §4 and §5 |
| Edits as commits to a `projectmagic` branch, squash-merged at once | The same repositories, whose CI and reviews skip that branch | `spec.md` §10 |
| Cross-repository references (`<repo>:<id>` in `Epic:`, `Waiting:` and `Backlog:`) | Repositories in the same team | `specs/conventions.md` |
| The agent section of `AGENTS.md` and `CLAUDE.md`, written when a repository is set up | Every repository set up by Project Magic | `src/lib/core/scaffold.ts` (`agentSection`) |
| The Insights API, `/insights/v1/` | Agents reading production | `standards.md` §6; not yet built (PM96) |
| The reference for *Tenants*, *Feedback and support* and *Errors, jobs and alerts* | Other See The Spark products | `seethespark/standards` `features.md`; `spec.md` §17, §19 and §22 |

## Depends on

| What | For | Where |
| --- | --- | --- |
| `seethespark/standards` | `standards.md`, pinned by version | `make standards` |
| `seethespark/pr-reviewer` | The automated review of every pull request | `.github/workflows/pr-review.yml`, `PR-REVIEW.md` |
| GitHub: an App, OAuth, webhooks, GraphQL and REST | Reading repositories, signing in, and every edit | `spec.md` §7, §10 and §11 |
| Slack: OAuth, the Web API and interactivity | The digest, Accept and Send back, raising an item | `spec.md` §11.2b and §11.2c |
| Postmark | Email: sign-in links, invitations, the digest | `spec.md` §11.2a and §17.9 |
| A model provider: Ollama, OpenAI or Anthropic | Optional inference and Ask | `spec.md` §3 and §13 |
| Neon (Postgres) and Vercel (functions, cron), in London | Hosting | `spec.md` §3 and §18 |
