<script lang="ts">
	import Words from '#lib/components/Words.svelte';
	import { m } from '#lib/text.ts';
	import { page } from '$app/state';
	import { ago } from '#lib/format.ts';

	let { data } = $props();
	const g = $derived(data.group);
</script>

<svelte:head><title>{m.ui_ops_error_operations_admin_project_magic()}</title></svelte:head>

<p class="muted">
	<a href="/admin/ops#errors">{m.ui_admin_operations()}</a> ·
	<a href="/admin/ops/errors">{m.ui_ops_errors()}</a>
</p>
<section class="panel">
	<h2 class="msg">{g.message}</h2>
	<p class="muted">
		<span class="pill">{g.source}</span>
		{#snippet route()}<code>{g.route ?? m.ui_ops_no_route()}</code>{/snippet}
		<Words message={m.ui_ops_on_route} parts={{ route }} />
		· {m.ui_ops_occurred({ count: g.occurrences, first: ago(g.firstSeen), last: ago(g.lastSeen) })}
		· {m.ui_ops_recent({ hour: g.hour, day: g.day })}
		{#if g.resolvedAt}· <span class="pill active"
				>{m.ui_ops_resolved_when({ when: ago(g.resolvedAt) })}</span
			>{/if}
	</p>
	{#if !g.resolvedAt}
		<form method="POST" action="/admin/ops?/fix">
			<input type="hidden" name="action" value="resolve" />
			<input type="hidden" name="fingerprint" value={g.fingerprint} />
			<input type="hidden" name="back" value={page.url.pathname} />
			<button class="button">{m.ui_ops_resolve()}</button>
			<span class="muted small">{m.ui_ops_once_it_is_fixed_it()}</span>
		</form>
	{/if}
</section>

<h2>{m.ui_ops_occurrences()}</h2>
{#each data.occurrences as o (o.ref)}
	<details class="occ" open={o.ref === data.ref || data.occurrences[0] === o}>
		<summary>
			<code>{o.ref}</code>
			<span class="muted"
				>{ago(o.at)} · {o.method ?? ''}
				{o.status ?? ''}{o.user ? ` · ${o.user}` : ''}{o.tenant ? ` · ${o.tenant}` : ''}{o.project
					? ` · ${o.project}`
					: ''}{o.version ? ` · ${m.ui_ops_build({ version: o.version })}` : ''}</span
			>
		</summary>
		{#if o.message !== g.message}<p class="msg">{o.message}</p>{/if}
		{#if o.stack}<pre>{o.stack}</pre>{:else}<p class="muted">{m.ui_ops_no_stack()}</p>{/if}
	</details>
{/each}

<style>
	.msg {
		overflow-wrap: anywhere;
		font-family: var(--mono);
		font-size: 15px;
		margin: 0;
	}
	.occ {
		background: var(--card);
		border: 1px solid var(--line);
		border-radius: var(--radius);
		padding: 0.5rem 0.8rem;
	}
	.occ summary {
		cursor: pointer;
	}
	pre {
		overflow-x: auto;
		font-size: 12px;
		background: var(--surface-1);
		padding: 0.6rem;
		border-radius: var(--radius);
	}
	form {
		display: flex;
		gap: 0.6rem;
		align-items: center;
		flex-wrap: wrap;
	}
</style>
