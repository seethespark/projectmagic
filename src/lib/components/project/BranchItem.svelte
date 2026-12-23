<script lang="ts">
	// An item as a branch's files have it (PM37): read only, and main's page a link away.
	import { page } from '$app/state';
	import StatusPill from '#lib/components/StatusPill.svelte';
	import { markLabel } from '#lib/branch-words.ts';
	import type { Mark } from '#lib/core/branch-view.ts';
	import type { itemView } from '#lib/server/project-views.ts';
	import { m } from '#lib/text.ts';

	let { item }: { item: ReturnType<typeof itemView> & { branch: string; mark: Mark | null } } =
		$props();
	const base = $derived(page.data.project.base as string);
</script>

<svelte:head><title>{item.id} {item.titleText}</title></svelte:head>

<p class="on" role="status">
	<strong>{item.branch}</strong>
	{#if item.mark}<span>{markLabel(item.mark)}</span>{/if}
	{#if item.mark !== 'new'}
		<a href="{base}/i/{encodeURIComponent(item.id)}">{m.branch_item_back()}</a>
	{/if}
</p>
<h1><span class="id">{item.id}</span> {@html item.titleHtml}</h1>
<p><StatusPill status={item.status} /></p>
{#if item.waitingHtml}<p>{@html item.waitingHtml}</p>{/if}
{#if item.meta.length}
	<dl>
		{#each item.meta as e, i (i)}
			<dt>{e.key}</dt>
			<dd>{@html e.html}</dd>
		{/each}
	</dl>
{/if}
<div class="prose">{@html item.bodyHtml}</div>

<style>
	.on {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem 0.9rem;
		background: var(--warn-bg);
		border-radius: var(--radius);
		padding: 0.5rem 0.75rem;
		font-size: 13px;
	}
	.id {
		font: 500 0.7em var(--mono);
	}
	dl {
		display: grid;
		grid-template-columns: max-content 1fr;
		gap: 0.2rem 1rem;
		font-size: 13.5px;
	}
	dt {
		color: var(--text-3);
	}
	dd {
		margin: 0;
	}
</style>
