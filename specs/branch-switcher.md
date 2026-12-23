# Seeing and changing items on a branch (PM37)

A design, **decided by Nick on 2026-12-23** (below). Phase 1 is built (`spec.md` §9.6). I read "It will reply on the branch being pushed to Github" as
**relies on**: only pushed branches exist for Project Magic (`spec.md` §7.1).

## Phase 1: look

A switcher on List and Board offers main (the default) and every **active** branch (§7.1), leaving out the
`projectmagic` branch and deployment branches. It is the Docs page's branch picker, so the two behave alike. The
choice is in the address (`?branch=feat/pm12-invoices`), so it can be shared, and is not remembered.

- Items and bugs are shown **as that branch's files have them**: the sync already stores and parses them, so it
  needs no new table, fetch or migration.
- A bar says which branch is shown, how far it is ahead of and behind main, and links its pull request.
- **Only what is known is marked.** The sync holds the branch's files and main's, not the version they both
  started from, so it can't say which side changed. An item that isn't the same as main's says **Differs from
  main**, as the item page does. One main doesn't have says **Not on main**, unless done history has it: then it
  says it has **shipped since**. Nothing is said about items the branch lacks.
- Read-only: no Edit, New, Accept or drag. An item opened from there shows the branch's text.
- A branch that has gone, or isn't active, shows main and says so.

## Phase 2: change

Today **every edit goes to the `projectmagic` branch** and is merged at once (§10.2). An edit on another branch
would be a commit straight onto it, with the person's own GitHub sign-in: no pull request and no merge, since the
branch's own pull request carries it.

The cost: an agent or a person is usually working on that branch. Their next push is refused until they pull, and
if they changed the same item they have a conflict to sort out. So, if it is built:

- only the item's text and meta line, and adding an item; no moving or removing;
- never main, nor `projectmagic`;
- refused if the item changed since the page loaded, as on main;
- the page says who last pushed to the branch and when, before saving.

A comment for an agent already reaches its branch: it is on the open pull request (PM32). That may be enough.

**Success signal (PM97).** A new event, `branch.viewed`: a team that picks a branch is using the switcher.

**Threats (STRIDE).**

- *Spoofing, elevation:* the route is `view`, as List and Board are. Phase 2's writes need `edit`, and GitHub
  checks the person's own right to push.
- *Tampering:* the branch name is matched against the stored branches; it never reaches a GitHub path as typed.
- *Repudiation:* phase 2's commits are the person's, and logged as other edits are.
- *Information disclosure:* a branch shows only what the project's members can already read through the tool.
- *Denial of service:* phase 1 reads the cache only.

## Decided (Nick, 2026-12-23)

1. Phase 1 is built by itself, with the marks above.
2. Phase 2 waits until phase 1 shows a need.
