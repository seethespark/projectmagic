# Bugs

Bugs found in this project, in the same format as `backlog.md`. Give each a `BUG` id and `**Type:** bug`:

    ### BUG1 What is broken
    **Status:** todo · **Type:** bug · **Found:** production · **Raised:** 2026-01-01 09:00

### BUG1 The unsaved edits bar runs the edit and its author together
**Status:** todo · **Size:** S · **Type:** bug · **Found:** development · **For:** agent

Seen on 2026-10-19 while trying PM32: with batch edits on, the list of unsaved edits reads
"comment on PT2by nickwhiteley", with no space before "by". It affects every pending edit's label.
The space at the start of `<span class="muted"> by {e.by}</span>` in `src/routes/p/[repo]/+layout.svelte`
is dropped. Put the space outside the span, for example `{' '}<span class="muted">by {e.by}</span>`.

### BUG2 The Epics tab runs status counts together
**Status:** todo · **Size:** S · **Type:** bug · **Found:** development · **For:** agent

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
**Status:** todo · **Size:** M · **Type:** bug · **Found:** production · **Raised:** 2026-12-16 · **For:** agent

Reported by Nick on 2026-12-16: when the backlog syncs, the page redraws, filters are removed and
what was typed into a new item can be lost. PM66 fixed one cause, the batch timer's reload, and is
live. These remain, found by reading the code:

- **The project header's buttons reload the whole page.** *Refresh*, *Save now*, *Discard*, *Batch
  edits* and *Merge* (`src/routes/p/[repo]/+layout.svelte`) are plain forms with no `use:enhance`,
  and they show on every project page, including *Add an item*. Pressing one throws away what was typed.
- **Refresh drops the filters**: `sync/+server.ts` returns to the Referer's `pathname`, without its
  query.
- **The other buttons drop them too.** Filters are set with `goto(…, { shallow: true })`, which
  changes the address bar but not `page.url`. The `back` field is built from `page.url`, so it has no
  filters.
- **A second filter replaces the first in the address**, for the same reason: `filter()` on the List
  and `setFilter()` on the Board start from `page.url`. Both filters apply until the page reloads,
  then only the last one does. A shared link has the same fault.

The last two were reproduced on 2026-12-16 in a small SvelteKit 3.1 app using the same filter code.
In that app `invalidateAll()` and `refreshAll()` kept both the filters and the typed text, so a
background reload alone wasn't the cause there. Check it again in Project Magic itself.

Fix: enhance the header's forms so they update data in place; keep filters in one place that every
link, form and reload reads; and warn before leaving a form with unsaved text, or keep a draft.
Cover it with a browser test: two filters and a half-written item survive a sync, *Refresh* and
*Save now*.

**Related, and worse if it happens:** on the document editor, `edit-doc/[...path]/+page.svelte`
keeps the typed text across a reload but takes the new `data.text` as the base for spotting
conflicts. If the document changed on main meanwhile, saving would overwrite that change without a
warning. Keep the base the editor opened with, as the item edit page does. Not reproduced.
