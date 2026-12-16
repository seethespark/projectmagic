# Spike 0.4: merging edits where main is protected (PM71)

**Passed, with one condition.** A workflow started by Project Magic can approve and merge its edits
where main needs a review. The condition is a setting that weakens the repository's reviews (below),
so the workflow must be a choice and not part of every set-up.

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

## What the build must do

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
- **A ruleset bypass avoids both**, since nothing needs to approve. It was shown to work for the
  admin role (case 8). GitHub Actions can't be given one ("must be part of the ruleset source or
  owner organization"); an installed App should be able to, and the Project Magic App would then
  have to make the merge, after checking the files itself.

## Not settled

- **The Project Magic App as the bypassing actor.** It wasn't installed on the scratch repository.
  Test this before choosing, as it may be better than the workflow: no workflow file and no setting.
- **Code owners.** The one code owner was also the author, who can't review their own pull request.
  Try it with a different code owner before saying it works.
- **The event sent with the App's own token.** It was sent with a person's here. GitHub's
  documentation asks for contents write, which the App has.
