# Spike 0.4: merging edits where main is protected (PM71)

**Not finished: the rules are drafted and tested, and nothing has run on GitHub yet.**

`decide.mjs` says whether a pull request may merge without a person, `run.mjs` approves and merges
it, and `projectmagic-merge.yml` is the workflow a repository would add.

```
node --test spikes/0.4-branch-protection/
```

## To run on a test repository

Each case opens a pull request from `projectmagic` as a person and records whether it merges.

| # | Main's protection | Method | Question |
| - | ----------------- | ------ | -------- |
| 1 | none | approve, merge | does the workflow work at all |
| 2 | one review (branch protection) | approve, merge | does the workflow's approval count |
| 3 | one review (ruleset) | approve, merge | the same, for a ruleset |
| 4 | one review, Actions may not approve | approve | how it fails, so it can be explained |
| 5 | code owner review of every file | approve, merge | does a code owner still have to approve |
| 6 | a required check that skips by `if` | approve, merge | does a skipped job pass |
| 7 | a required check that never starts | approve, merge | does it block for good |
| 8 | one review (ruleset), GitHub Actions on the bypass list | merge only | is a bypass simpler |
| 9 | case 2, with `AGENTS.md` changed too | approve | is it left for a person |

Case 8 uses GitHub Actions as the bypassing app, which stands in for the Project Magic App.

## Known before running

- The setting that lets Actions approve is off in `seethespark/projectmagic`, so a repository may
  need it turned on, by someone with admin rights.
- GitHub's changelog and a community thread disagree on whether a workflow's approval counts.
- The organisation is on GitHub's free plan, where a private repository can't protect a branch, so
  the test repository has to be public.
- Anyone who can push can use the `projectmagic` branch, so adding the workflow means anyone with
  write access can change the backlog files without a review. A repository's owner must know that.
- **Project Magic won't notice the merge.** `edit_state` is cleared only by its own merge
  (`src/lib/server/edits.ts`), not by a sync, so the *Edits are waiting in PR #n* notice would stay
  after the workflow merges it, until the next edit. From reading the code; the build needs the sync
  to clear it when that pull request has closed. Merging by hand on GitHub has the same fault.
