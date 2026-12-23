<script lang="ts">
	import { m } from '#lib/text.ts';
	// A project's views as tabs, a menu on a phone, with the open one below.
	import { goto } from '$app/navigation';
	import { navigating, page } from '$app/state';
	import type { Snippet } from 'svelte';

	let {
		base,
		tabs,
		children
	}: {
		/** The first tab's address, which the others' start with. */
		base: string;
		tabs: { href: string; label: string; count?: number; hide?: boolean }[];
		children: Snippet;
	} = $props();
	const going = $derived(navigating.to?.url.pathname ?? null);
	const from = $derived(navigating.from?.url.pathname ?? null);
	// A tab's address may carry a query (PM37's branch): only its path says which tab is open.
	const path = (href: string) => href.split('?')[0];
	const busy = (href: string) =>
		!!going &&
		going !== from &&
		(path(href) === base ? going === base : going.startsWith(path(href)));
	const current = (href: string) =>
		path(href) === base ? page.url.pathname === base : page.url.pathname.startsWith(path(href));
</script>

<div class="view">
	<select
		class="tabs-select"
		aria-label={m.ui_tabs_view()}
		value={tabs.find((t) => !t.hide && current(t.href))?.href ?? base}
		onchange={(e) => void goto(e.currentTarget.value)}
	>
		{#each tabs.filter((t) => !t.hide) as t (t.href)}
			<option value={t.href}>{t.label}{t.count !== undefined ? ` (${t.count})` : ''}</option>
		{/each}
	</select>

	<nav class="tabs" aria-label={m.ui_team_project()}>
		{#each tabs.filter((t) => !t.hide) as t (t.href)}
			<a
				href={t.href}
				aria-current={current(t.href) ? 'page' : undefined}
				aria-busy={busy(t.href) || undefined}
			>
				{t.label}{#if t.count !== undefined}<span class="count">{t.count}</span>{/if}
			</a>
		{/each}
	</nav>

	{@render children()}
</div>

<style>
	.tabs {
		display: flex;
		gap: 0.25rem;
		border-bottom: 1px solid var(--line);
		margin: 1rem 0 1.5rem;
		overflow-x: auto;
		overflow-y: hidden; /* x:auto would let it scroll vertically too (BUG6) */
	}
	.tabs a {
		padding: 0.5rem 0.8rem;
		text-decoration: none;
		color: var(--text-2);
		border-bottom: 2px solid transparent;
		margin-bottom: -1px;
		white-space: nowrap;
	}
	.tabs a[aria-busy='true'] {
		color: var(--text);
		border-bottom-color: var(--accent);
	}
	.tabs a[aria-current='page'] {
		color: var(--text);
		border-bottom-color: var(--text);
		font-weight: 500;
	}
	.tabs-select {
		display: none;
		width: 100%;
		margin: 1rem 0 1.25rem;
		border: 1px solid var(--line-strong);
		background: var(--card);
		border-radius: var(--radius);
		padding: 0.45rem 0.6rem;
	}
	.count {
		font: 11px var(--mono);
		background: var(--surface-3);
		border-radius: 999px;
		padding: 0 0.4rem;
		margin-left: 0.4rem;
	}
	@media (max-width: 760px) {
		.tabs {
			display: none;
		}
		.tabs-select {
			display: block;
		}
		/* The view menu shares a row with the list's Filters and Add buttons, so it is narrow. */
		.view {
			display: flex;
			flex-wrap: wrap;
			align-items: center;
			gap: 0 0.5rem;
		}
		.view > :global(*) {
			flex: 1 1 100%;
		}
		.view > :global(.tools) {
			flex: 1 1 0;
			min-width: 0;
		}
		.tabs-select {
			flex: 0 0 auto;
			width: auto;
			max-width: 8rem;
			margin: 0.6rem 0 0.8rem;
		}
	}
</style>
