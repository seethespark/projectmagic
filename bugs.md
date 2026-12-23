# Bugs

Bugs found in this project, in the same format as `backlog.md`. Give each a `BUG` id and `**Type:** bug`:

    ### BUG1 What is broken
    **Status:** todo · **Type:** bug · **Found:** production · **Raised:** 2026-01-01 09:00

### BUG1 The unsaved edits bar runs the edit and its author together
**Status:** done · **Size:** S · **Type:** bug · **Found:** development · **Epic:** EP3 · **For:** agent · **Branch:** `fix/ep3-bugs`

Seen on 2026-10-19 while trying PM32: with batch edits on, the list of unsaved edits reads
"comment on PT2by nickwhiteley", with no space before "by". It affects every pending edit's label.
The space at the start of `<span class="muted"> by {e.by}</span>` in `src/routes/p/[repo]/+layout.svelte`
is dropped. Put the space outside the span, for example `{' '}<span class="muted">by {e.by}</span>`.

### BUG2 The Epics tab runs status counts together
**Status:** done · **Size:** S · **Type:** bug · **Found:** development · **Epic:** EP3 · **For:** agent · **Branch:** `fix/ep3-bugs`

Seen on 2026-10-19 while trying PM36: under an epic's bar, the counts read "0 of 2 done · 1 built,1
todo", with no space after the comma. The `{#if i},{/if}` in the counts' `{#each}` in
`src/routes/p/[repo]/epics/+page.svelte` loses the whitespace between the comma and the next count.
Write the separator as `{#if i}, {/if}` or `{i ? ', ' : ''}`.

### BUG3 Connecting GitHub fails with a 500 when GitHub refuses the person's access token
**Status:** done · **Size:** S · **Type:** bug · **Found:** production · **Raised:** 2026-10-26 12:00

Seen on 2026-10-26 (version 4420630, ref `ugysapee`): a new user, signed in from an incognito window,
installed the App on a different GitHub org. On the way back, `/tenant/installations/setup` returned a
500 with `GitHub 401 /user/installations?per_page=100: Bad credentials`. GitHub can refuse a user access
token before it expires: one it has only just issued, or one it revoked while another server instance
still had it cached. The user client treated any 401 as fatal. Now `userClient` in
`src/lib/server/user-token.ts` drops the cached token on a 401, waits a second and tries once more with a
fresh one. If GitHub refuses that one as well, it asks the person to sign in again instead of returning a 500.

### BUG4 Refreshing a project clears the filters and loses a half-written item
**Status:** done · **Size:** M · **Type:** bug · **Found:** production · **Raised:** 2026-12-16 · **For:** agent

Reported by Nick on 2026-12-16: when the backlog syncs, the page redraws, filters are removed and
what was typed into a new item can be lost. PM66 fixed one cause, the batch timer's reload, and is
live. Later that day, opening an item to edit while a
refresh ran took Nick back to the list.

The causes, reproduced in a small SvelteKit app:

- The project header's buttons (*Refresh*, *Save now*, *Discard*, *Batch edits*, *Merge*) were plain
  form posts on every project page. The whole page reloaded when the answer came, to where the button
  was pressed, even if the person had since opened an item or was typing.
- Refresh went back without the filters. The other buttons never had them: filters are set with a
  shallow `goto`, which changes the address bar but not `page.url`.
- For the same reason a second filter replaced the first in the address.

Built: the buttons send from the page and reload its data in place, and the address keeps every
filter. Checked in a browser with the real header and made-up data: a refresh that finishes after an
item is opened leaves it open with its text, and filters survive. Also, a background reload no longer
resets who a comment is for, and the document editor keeps the base it opened with, so a change on
main meanwhile is a conflict and not overwritten; those two have no browser check.

Not covered: *Accept* on the Overview is still a plain post, and saving an item then moving on before
it finishes still takes you to the saved item. There is no warning on leaving a half-written item.

### BUG5 A project address that doesn't exist shows a plain "404 Not found"
**Status:** done · **Size:** S · **Type:** bug · **Found:** production · **Raised:** 2026-12-16 · **Epic:** EP3 · **For:** agent.claude.opus

`/p/<a name that isn't a project>` shows SvelteKit's bare fallback page, with no way back, instead of
`src/routes/+error.svelte`. The access check in `src/hooks.server.ts` throws the 404 in the `handle`
hook, before any page loads; its 403s probably do the same. Show the designed page for both, without
weakening the check: it must still run before any project's data is read, and a project that exists but
isn't yours must look the same as one that doesn't. At the least, add a styled `src/error.html`.

**Fixed:** both show the app's own page, with the menus, and a 403 says why: your role on the project or in
the team, or a team that isn't active yet. The check runs where it did. Checked in a production build as a
plain member: a project that exists but isn't yours gives the same page and headers as one that doesn't.
`src/error.html` is styled too, for when the database is down.

### BUG6 A stray scrollbar at the end of the project tabs
**Status:** done · **Size:** S · **Type:** bug · **Found:** production · **Raised:** 2026-12-16 · **Epic:** EP3 · **For:** agent · **Branch:** `fix/ep3-bugs`

Seen in Chrome on Linux at 1280px: a small vertical scrollbar at the right-hand end of the tabs. `.tabs`
in `src/routes/p/[repo]/+layout.svelte` sets `overflow-x: auto`, which lets it scroll vertically too, and
the links' `margin-bottom: -1px` is the likely cause of the overflow. Tabs must still scroll sideways
on a phone. Check `.tabs` in `src/app.css` for the same fault.

### BUG7 Labels spill over the edge of Board cards
**Status:** done · **Size:** S · **Type:** bug · **Found:** production · **Raised:** 2026-12-16 · **Epic:** EP3 · **For:** agent · **Branch:** `fix/ep3-bugs`

With a long **For** value, such as `agent.claude.opus`, the labels at the top of a card run past its
right-hand edge. Let `.top` and `.tags` in `src/routes/p/[repo]/board/+page.svelte` wrap. Check a card
with a star, a bug label, a long For, an epic and a size.

### BUG8 Some filters are styled and others are browser defaults
**Status:** done · **Size:** S · **Type:** bug · **Found:** production · **Raised:** 2026-12-16 · **Epic:** EP3 · **For:** agent · **Branch:** `fix/ep3-bugs`

On the List, Status, Job and Type have the app's style, while Epic and For don't; on the Board none do.
The style is in the List page's own `<style>`, which doesn't reach `EpicFilter.svelte` and
`AssigneeFilter.svelte`. Put one style where all of them get it, such as `FilterBar.svelte`.

### BUG9 On a phone, short pages spread the header down the screen
**Status:** done · **Size:** S · **Type:** bug · **Found:** development · **Raised:** 2026-12-17 · **Epic:** EP3 · **For:** agent · **Branch:** `fix/ep3-bugs`

Found by PM78 at 390px. On any page shorter than the screen, such as Welcome, waiting for approval, or a new
project's List, the logo, the project picker and the page drift apart with large gaps. A new person meets
this on every page of their first visit. `.shell` in `src/routes/+layout.svelte` is a wrapping flex box with
`min-height: 100vh`, so its lines stretch to fill it. Add `align-content: flex-start` at 760px and below.

### BUG10 Some pages are wider than a phone
**Status:** done · **Size:** S · **Type:** bug · **Found:** development · **Raised:** 2026-12-17 · **Epic:** EP3 · **For:** agent · **Branch:** `fix/ep3-bugs`

Found by PM78. At 390px these scroll sideways: Docs (200px too wide, so text runs off the screen), Audit
(137), Installations (102), Branches (98), Members (95) and the add form (4). Let long names wrap, and
let a wide table scroll inside its own box. The Board doesn't scroll, but its introduction is squeezed
beside the tab picker: put it below.

**Done when:** no page is wider than the screen at 390px.

### BUG11 A project still on its first sync is listed as "without a backlog"
**Status:** done · **Size:** S · **Type:** bug · **Found:** development · **Raised:** 2026-12-17 · **Epic:** EP3 · **For:** agent.claude.opus

Found by PM78. Straight after connecting GitHub, the Overview says "Also installed, without a backlog:
projectmagic" of a repository that has one but hasn't been read yet. It stays until the page is loaded
again, as nothing refreshes it. The Installations page also counts only the projects added so far. Say "Reading
projectmagic…" for a project that has never synced, and look again every few seconds until all have.

**Fixed:** as above, on the Overview, Installations and the project's own pages, whose List said "This
repository has no backlog.md" too. They update by themselves, for up to three minutes. A repository whose
first read failed is also no longer listed as without a backlog: it says that it couldn't be read.

Found on the way, and fixed: when a page refreshed itself and the connection or the server failed, the whole
page became "Something went wrong", losing what was being typed. The refresh that saves batch edits did this
too. Such a refresh now checks first that the server answers, and otherwise leaves the page alone and tries again. And a repository that had never been
read successfully was tried again by every Overview that loaded; now it is at most every ten minutes.

### BUG12 Activity can't be reached on a phone
**Status:** done · **Size:** S · **Type:** bug · **Found:** development · **Raised:** 2026-12-17 · **Epic:** EP3 · **For:** agent · **Branch:** `fix/ep3-bugs`

Found by PM78. At 760px and below the header links to Overview and Search, and neither it nor the user menu
links to Activity. Add it to the user menu at that width.

### BUG13 An item in a backlog without sections can't be moved from its Edit page
**Status:** done · **Size:** S · **Type:** bug · **Found:** development · **Raised:** 2026-12-17 · **Epic:** EP3 · **For:** agent · **Branch:** `fix/ep3-bugs`

Found by PM70. Where `backlog.md` has no `##` headings, as a new project's doesn't, the *Move* menu offers only
"Top of Bugs", and choosing it is refused. Dragging in the list works. The Add page has the same case and
offers the backlog itself, as section -1.

**Done when:** the menu offers the top of the backlog and a place after each of its items.

### BUG14 Slack's button presses are refused before they reach Project Magic
**Status:** done · **Size:** S · **Type:** bug · **Found:** production · **Raised:** 2026-12-18 · **Epic:** EP3 · **For:** person · **Branch:** `fix/slack-csrf` · **Change:** customer

Found by Nick on #166. Slack posts presses to `/api/slack/interact` as a form, with no `Origin`, and
SvelteKit's cross-site form check refused every one with a 403. It is off in dev, so the tests and the walk
missed it. The check now runs in `hooks.server.ts`, with the same rule, except for routes that check a
signature over the whole request, and a Playwright test against the production build covers both sides.


### BUG15 The pages send no Content-Security-Policy
**Status:** done · **Size:** S · **Type:** bug · **Found:** development · **Raised:** 2026-12-18 · **Epic:** EP4 · **For:** person · **Branch:** `fix/bug16-20-hardening` · **Change:** customer

Found by PM95's STRIDE review (`spec.md` §9). Repository text is rendered through rehype-sanitize, and that is
the only guard: a gap in the sanitiser, or a `{@html}` that skips it, would run script on the page. SvelteKit's
`csp` option with `mode: 'auto'` adds nonces to what it renders. Scripts and styles from this origin only,
no framing, and forms posting only back to it, as Datamunger's web app does. Check the Stitch-derived styles,
the feedback dialog and the Slack and GitHub redirects still work under it.

### BUG16 Anyone can fill the error list with badly signed webhooks
**Status:** done · **Size:** S · **Type:** bug · **Found:** development · **Raised:** 2026-12-18 · **Epic:** EP4 · **For:** person · **Branch:** `fix/bug16-20-hardening` · **Change:** routine

Found by PM95 (`spec.md` §7). `/api/github/webhook` records an error for every delivery whose signature is
wrong, so a stranger posting in a loop fills `app_error` and can raise the alert. A wrong secret matters, but
one record a run of them is enough: count refusals, and record one error per hour while they go on.

### BUG17 The browser's error reports are limited only per running instance
**Status:** done · **Size:** S · **Type:** bug · **Found:** development · **Raised:** 2026-12-18 · **Epic:** EP4 · **For:** person · **Branch:** `fix/bug16-20-hardening` · **Change:** routine

Found by PM95 (`spec.md` §22). `/api/client-error` allows 30 reports a minute from one address, counted in
memory, so each new serverless instance starts again and the limit barely holds. Count in the database, or
cap the stored reports per error group, so a flood can't grow the table.

### BUG18 The cron secret is compared as a plain string
**Status:** done · **Size:** S · **Type:** bug · **Found:** development · **Raised:** 2026-12-18 · **Epic:** EP4 · **For:** person · **Branch:** `fix/bug16-20-hardening` · **Change:** routine

Found by PM95 (`spec.md` §7). `/api/cron/sync` compares the bearer token with `!==`. Every other secret is
compared in constant time (`crypto.ts`, `webhook.ts`): do the same here.

### BUG19 Any viewer can spend a team's GitHub budget by pressing refresh
**Status:** done · **Size:** S · **Type:** bug · **Found:** development · **Raised:** 2026-12-18 · **Epic:** EP4 · **For:** person · **Branch:** `fix/bug16-20-hardening` · **Change:** customer

Found by PM95 (`spec.md` §7). `/p/[repo]/sync` needs only `view`, and syncs as often as it is posted. Syncs
coalesce, but one after another they use the installation's rate limit, which the whole team shares. Skip
a refresh within a minute of the last sync, and say so.

### BUG20 A recorded error can keep a value from the database, such as an email address
**Status:** done · **Size:** S–M · **Type:** bug · **Found:** development · **Raised:** 2026-12-18 · **Epic:** EP4 · **For:** person · **Branch:** `fix/bug16-20-hardening` · **Change:** routine

Found by PM95 (`spec.md` §22). `errorText` stores a message as thrown. Postgres puts the row's values in some
messages (`Key (lower(login_email))=(pat@x.test) already exists`), and GitHub's can quote a path or a title.
The standard says logs never contain secrets or data values. Keep Postgres errors to their code, constraint and
table, and cut values out of others, with tests for the shapes seen in `app_error`.

### BUG21 An organisation's admin cannot connect it unless they installed the App
**Status:** built · **Waiting:** Nick's check, after adding *Organization members: read* to the GitHub App · **Size:** S · **Type:** bug · **Found:** production · **Raised:** 2026-12-18 · **For:** person · **Branch:** `fix/bug21-org-admin-check` · **Change:** customer

Seen on 2026-12-18 on projectmagic.work, after moving to a new database: Nick, an admin of seethespark, was
told "You are not an admin of seethespark on GitHub, so you cannot connect it". The installation was recorded
on the redirect (`ensureRecorded`), so it has no installer, and the fallback check, `GET
/user/memberships/orgs/{org}` with the person's token, needs the App's **Organization members: read**
permission, which §11.3 leaves out. GitHub answers 403, which is read as "not an admin". So only the person
who installed the App can ever connect an organisation. Ask for the permission, and when GitHub still refuses
(an owner has not accepted it yet), say that instead of "not an admin".

### BUG22 Setting up a repository repeats the agent section in a CLAUDE.md that imports AGENTS.md
**Status:** built · **Waiting:** Nick's check · **Size:** S · **Type:** bug · **Found:** production · **Raised:** 2026-12-22 · **Epic:** EP3 · **For:** person · **Branch:** `fix/bug22-duplicate-agent-section` · **Change:** routine

Found on 2026-12-22: main's tests fail. When this repository was set up again (#179), its `CLAUDE.md` held only
`@AGENTS.md`, which has the *Project Magic* section, and set-up added the section to `CLAUDE.md` as well, because it
looks for the heading in each file alone. An agent then reads the rules twice, and the two copies can drift. A
`CLAUDE.md` that imports `AGENTS.md` should be left alone, as `AGENTS.md` has the section or is about to get it.

### BUG23 Every pull request's CI fails, as it runs no Postgres 18
**Status:** built · **Waiting:** Nick's check · **Size:** S · **Type:** bug · **Found:** development · **Raised:** 2026-12-22 · **Epic:** EP4 · **For:** person · **Branch:** `fix/bug23-ci-database` · **Change:** routine

Since PM91 the schema needs Postgres 18 (`uuidv7()`), but `ci.yml` still ran the unit tests on 17, so every database
test failed. The Playwright job has no database at all, and `/` and `/signin` read the sign-up mode from it, so they
answered 500 there. Run both jobs on Postgres 18, and give Playwright's a migrated and seeded one.

### BUG24 Raise an item's shortcuts can't appear in Slack
**Status:** built · **Waiting:** Nick's check in Slack · **Size:** S · **Type:** bug · **Found:** development · **Raised:** 2026-12-22 · **Epic:** EP3 · **For:** person · **Branch:** `feat/pm84-slack-manifest` · **Change:** customer

Found while writing PM84's manifest. *Connect Slack* asks for the bot scopes `chat:write` and `im:write`, but Slack
offers an app's shortcuts (PM69) only in a workspace that granted it `commands`. And the message shortcut's name,
*Raise an item from this message*, is longer than the 24 characters Slack allows. Ask for `commands`, and call it
*Raise this as an item*. A workspace connected before this uses *Connect again* once.

### BUG25 Nobody can sign in by email, or accept an invitation from its link
**Status:** built · **Waiting:** Nick's check · **Size:** S · **Type:** bug · **Found:** production · **Raised:** 2026-12-22 · **Epic:** EP3 · **For:** person · **Branch:** `fix/bug25-email-links-origin` · **Change:** customer

Found by PM100's browser tests; it has been so since PM70. Pressing *Sign in* on an emailed link, or *Join* on an
invitation's page, answers "Cross-site POST form submissions are forbidden". Both pages ask the browser for
`no-referrer`, so that the token in their address isn't passed on, and a browser told that sends its own forms with
`Origin: null`, which the cross-site check refuses. `same-origin` keeps the address from every other site just as well,
and sends the real origin with the form.

### BUG26 Raise an item in Slack answers "Sorry, that didn't work", and nothing says why
**Status:** built · **Waiting:** Nick's check in Slack · **Size:** S · **Type:** bug · **Found:** production · **Raised:** 2026-12-22 09:10 · **Epic:** EP3 · **For:** person · **Branch:** `fix/bug26-slack-raise` · **Change:** customer

Reported by Nick. Slack says that when `/api/slack/interact` answers with anything but a 200, or takes more than three
seconds. Two faults could each cause it, and nothing in Project Magic tells them apart:

- The shortcut was answered only after about eight database reads and a call or two to Slack, one after another. On an
  instance that is starting, that can pass three seconds, which also spends the trigger that opens the form.
- A request whose signature doesn't match `SLACK_SIGNING_SECRET`, or that comes while it isn't set, is a 401 that is
  recorded nowhere.

Answer first and open the form at once, filling it in when the projects are known. Record a refused signature with its
reason in *Operations*, and say there and in `/api/health` whether Slack's settings are present. Nick also asked for
names that say whose shortcut it is: *Raise Project Magic item*, and *Raise in Project Magic* on a message (Slack
allows 24 characters).

### BUG27 A Slack shortcut does nothing when no team connects the workspace
**Status:** built · **Waiting:** Nick's check in Slack · **Size:** S · **Type:** bug · **Found:** production · **Raised:** 2026-12-22 10:03 · **Epic:** EP3 · **For:** person · **Branch:** `fix/bug27-slack-not-connected` · **Change:** customer

Reported by Nick. *Raise Project Magic item* does nothing, with no error. Production's log says "No team here connects
that Slack workspace" for both presses. A form is opened with the workspace's token, and there is none until a team
admin chooses *Connect Slack*; since BUG26 Slack has been told all is well by then.

Answer a message's menu in words. The global shortcut comes with nowhere to answer, so let Slack say it failed, and
say in *Operations* what to do.

### BUG28 The invitation-by-email browser test sometimes fails, its name box empty
**Status:** built · **Waiting:** Nick's check · **Size:** S · **Type:** bug · **Found:** development · **Raised:** 2026-12-23 16:15 · **For:** person · **Branch:** `fix/bug28-invite-hydration` · **Change:** routine

`src/routes/email-links.e2e.ts`, "an invitation by email is accepted from its link", fails now and then (about 1 run
in 15 on a two-core machine): after Join is pressed the form is still there, the name box is empty and no error shows.
The likely cause, not yet proved, is that the test types before the page has hydrated, and hydration resets
`value={… ?? ''}` in `src/routes/invite/[token]/+page.svelte`, so the `required` box blocks the submit. A person who
types quickly on a slow connection would lose their name the same way.

Also seen once, and not explained: `journeys.e2e.ts`, "someone new makes a team…", timed out on
`/signin?error=not-invited`.

Cause confirmed: a browser test that holds the page's scripts back, types, then lets them load finds the box emptied.
The name is now bound (`bind:value`), which keeps what was typed. The `journeys.e2e.ts` timeout is not explained and
was not looked into.

### BUG29 What is typed in other boxes before the page is ready is lost
**Status:** built · **Waiting:** Nick's check · **Size:** S · **Type:** bug · **Found:** development · **Raised:** 2026-12-23 20:40 · **For:** person · **Branch:** `fix/bug29-early-typing` · **Change:** routine

Raised in the review of BUG28's fix. The email boxes on the sign-in, home, welcome and settings pages, and the question
box on Ask, set `value={…}`, so hydration emptied what had been typed. Each is now bound, and
`src/routes/early-typing.e2e.ts` types into each with the page's scripts held back. The test skips the Ask box where no
model is configured, as in CI; it was run once with the page forced on, failing before the fix and passing after it.
Other boxes filled from saved settings were not looked at.
