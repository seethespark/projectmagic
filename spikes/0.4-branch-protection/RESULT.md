# Spike 0.4: merging edits where main is protected (PM71)

**Passed: the Project Magic App can do it, with no workflow.** On older branch protection it approves the
pull request, and the person's merge then goes through. On a ruleset it can also be put on the bypass
list, which gets past required checks too. A published GitHub Action also works, but isn't needed.

Run on 2026-12-16 against a public scratch repository, with pull requests opened by its admin.

```
node --test spikes/0.4-branch-protection/decide.test.mjs
node spikes/0.4-branch-protection/cases.mjs <owner>/<repo>-test
```

`decide.mjs` says whether a pull request may merge without a person, `run.mjs` approves and merges
it, and `projectmagic-merge.yml` is the workflow a repository adds.

| # | Main's protection | Merge as the person, as today | With the workflow |
| - | ----------------- | ----------------------------- | ----------------- |
| 1 | none | not tried | merged |
| 2 | one review, branch protection | refused | **merged**: its approval counts |
| 3 | one review, ruleset | refused | **merged** |
| 4 | one review, Actions may not approve | refused | failed: `approve: 422 Unprocessable Entity` |
| 5 | code owner review | refused | merged, but see below |
| 6 | a required check whose job skips by `if` | refused | merged: a skipped job passes |
| 7 | a required check that never starts | refused | refused: `405 Required status check … is expected` |
| 8 | ruleset with admins on the bypass list | **merged**, with no workflow | not needed |
| 9 | one review, `AGENTS.md` changed too | refused | left for a person |

## The App on the bypass list

```
node --env-file=.env spikes/0.4-branch-protection/bypass.mjs <owner>/<repo>-test
```

The person opens the pull request, and the App merges it with its own installation token. Main has a
ruleset needing one review, and the App is a bypass actor for pull requests only.

| # | Case | Merge as the person | Merge as the App |
| - | ---- | ------------------- | ---------------- |
| A | App not on the bypass list | refused | refused |
| B | App on the bypass list | refused | **merged** |
| C | and a code owner's review | refused | **merged** |
| D | and a required check that never starts | refused | **merged** |
| E | branch protection, not a ruleset | not tried | refused |
| F | App pushes straight to main | - | refused: a pull request is still needed |
| G | the branch moved after it was checked | - | refused, because the merge names the commit |

- **No new App permission is needed.** The commit on main still has the person as its author.
- **GitHub no longer judges these merges, so Project Magic must.** Before using the App's token it
  checks that the person may edit the project, that the pull request comes from `projectmagic` in the
  same repository, and that only the backlog, bugs, epics and plan files changed (`decide.mjs`). It
  names the commit it checked (case G). Anything else waits for a review, as now.
- **The bypass covers every rule in that ruleset**, required checks included, and any pull request the
  App merges. A fault in those checks would let a change past review, so they need thorough tests.
- **A team turns it on** by adding the App to the ruleset's bypass list. Project Magic can't do it: it
  has no administration permission, and shouldn't.

## The App approves the pull request

Same runner, cases H to K, with older branch protection that includes admins. The person opens the pull
request and the App, a second identity, approves it. Then the person merges it.

| # | Case | Person's merge, before | After the App approves |
| - | ---- | ---------------------- | ---------------------- |
| H | one review | refused | **merged** |
| I | and a code owner's review | refused | merged, but the only code owner was the author |
| J | and a required check that never starts | refused | refused: the check is still expected |
| K | one review, and Actions may not approve | refused | **merged** |

- **It needs nothing from the team**: no bypass list, and the Actions setting doesn't apply to an App
  (case K). The App's present permissions are enough.
- **So Project Magic must ask first.** It could approve in any repository it is installed on that counts
  the approval, which would surprise a team that set up reviews on purpose. It must be off until an
  admin of the repository turns it on, and follow the same checks as the bypass.
- **Required checks still have to pass**, which is a safeguard the ruleset bypass loses.
- The approval names the commit that was checked.

## What the workflow would need

- **Start it with `repository_dispatch`.** The first version used `pull_request_target`, which GitHub
  blocks on public repositories by default: every run was a `startup_failure`. Both run the default
  branch's copy of the rules. Project Magic sends the event when GitHub refuses its merge.
- **Say what is wrong.** Case 4 needs *Allow GitHub Actions to create and approve pull requests*, and
  case 7 a check that skips by `if` and not by `paths-ignore`. Neither message explains itself.
- **Clear the pending notice.** `edit_state` is cleared only by Project Magic's own merge
  (`src/lib/server/edits.ts`), not by a sync, so *Edits are waiting in PR #n* would stay after the
  workflow merges. Merging by hand on GitHub has the same fault. From reading the code.

## The trade-off

- **The setting applies to the whole repository.** With it on, anyone who can push a branch could
  add a workflow of their own that approves their own pull request. Not tried here, but it is why
  GitHub made it a setting.
- **The backlog files lose their review**: anyone with write access can change them through the
  `projectmagic` branch, and agents act on what they say.
- **The App on the bypass list avoids the setting**, though not the lost review of backlog files.

## Not settled

- **An organisation's repository.** Both parts ran on one owned by a person. Rulesets set for a whole
  organisation, and branch protection's own bypass list there, weren't tried.
- **Code owners, with the workflow or the App's approval.** The one code owner was also the author. With a
  different code owner, expect a person to be needed. It doesn't matter to the App's bypass (case C).
- **The App's approval on a ruleset.** Only tried on branch protection.
- **The workflow's event sent with the App's own token.** It was sent with a person's here.
