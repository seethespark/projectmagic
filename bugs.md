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
**Status:** built · **Waiting:** Nick's check · **Size:** M · **Type:** bug · **Found:** production · **Raised:** 2026-12-16 · **For:** agent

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
