<script lang="ts">
	import { m } from '#lib/text.ts';
	import { page } from '$app/state';
	import StatusPill from './StatusPill.svelte';
	import { markLabel } from '#lib/branch-words.ts';
	import type { Mark } from '#lib/core/branch-view.ts';
	import { BACKLOG_SOURCE } from '#lib/core/status.ts';
	import type { Row } from '#lib/server/item-view.ts';

	let { item, base, branch, mark }: { item: Row; base: string; branch?: string; mark?: Mark } =
		$props();
	const query = $derived(branch ? `?branch=${encodeURIComponent(branch)}` : '');

	// PM77: "the backlog" is the usual answer, so it says nothing — leave it out of the row, and
	// show no empty line when there is nothing else to say. The item page still says it.
	// Text parts render as text; only waitingHtml is pre-escaped HTML, so the model-derived
	// inferred values are never interpolated into HTML.
	// In a string so Svelte keeps the spaces (a bare text node in the {#if} is trimmed).
	const DOT = ' · ';

	const parts = $derived.by(() => {
		const out: { cls: string; text?: string; html?: string; title?: string }[] = [];
		if (item.source !== BACKLOG_SOURCE) out.push({ cls: '', text: item.source });
		if (item.waitingHtml) out.push({ cls: 'waiting', html: `waiting on ${item.waitingHtml}` });
		if (item.noMeta) out.push({ cls: 'nometa', text: 'no meta line' });
		if (item.inferred && !page.data.ai?.optedOut)
			out.push({
				cls: 'inferred',
				text: `inferred ${item.inferred.status}${item.inferred.waiting ? `, waiting on ${item.inferred.waiting}` : ''}`,
				title: `Proposed by ${item.inferred.model} from the item's text`
			});
		return out;
	});
</script>

<details class="row">
	<summary>
		<span class="status"><StatusPill status={item.status} /></span>
		<span class="title">
			<a class="id" href="{base}/i/{encodeURIComponent(item.id)}{query}">{item.id}</a>
			{#if item.star}<span class="star" title={m.ui_row_on_the_cut_line()}>★</span>{/if}
			<span>{@html item.titleHtml}</span>
		</span>
		<span class="tags">
			{#if mark}<span class="tag pending">{markLabel(mark)}</span>{/if}
			{#if item.pending}<span class="tag pending" title={m.ui_row_changed_in_the_open_project()}
					>{m.ui_row_pending()}</span
				>{/if}
			{#if item.blocked && item.status !== 'blocked'}<span class="tag warn"
					>{m.ui_row_blocked()}</span
				>{/if}
			{#each item.drift as d, i (i)}<span class="tag warn" title={d.text.replace(/`/g, '')}
					>{d.label}</span
				>{/each}
			{#if item.type === 'bug'}<span class="tag bug" title={m.ui_row_type_bug()}
					>{m.ui_row_bug()}</span
				>{/if}
			{#if item.job}<span class="tag">{item.job}</span>{/if}
			{#if item.assignee}<span class="tag mono" title={m.ui_form_for()}>{item.assignee}</span>{/if}
			{#if item.epic}<span class="tag mono" title={m.ui_form_epic()}>{item.epic}</span>{/if}
			{#if item.size}<span class="tag size">{item.size}</span>{/if}
		</span>
		{#if parts.length}
			<span class="source">
				{#each parts as p, i (i)}{#if i}{DOT}{/if}{#if p.cls}<span class={p.cls} title={p.title}
							>{#if p.html}{@html p.html}{:else}{p.text}{/if}</span
						>{:else if p.html}{@html p.html}{:else}{p.text}{/if}{/each}
			</span>
		{/if}
	</summary>
	{#if item.bodyHtml}<div class="body prose">{@html item.bodyHtml}</div>{/if}
	{#if item.textElsewhere}
		<p class="body">
			<a href="{base}/i/{encodeURIComponent(item.id)}{query}">{m.ui_row_read_on_its_page()}</a>
		</p>
	{/if}
</details>

<style>
	.row {
		border-bottom: 1px solid var(--line);
	}
	summary {
		display: grid;
		grid-template-columns: 6.5rem 1fr auto;
		gap: 0.15rem 0.75rem;
		align-items: baseline;
		padding: 0.6rem 0.25rem;
		cursor: pointer;
		list-style: none;
	}
	summary::-webkit-details-marker {
		display: none;
	}
	summary:hover {
		background: var(--surface-1);
	}
	.status {
		justify-self: start;
	}
	.title {
		font-size: 15px;
		min-width: 0;
	}
	.id {
		font: 500 12.5px var(--mono);
		text-decoration: none;
		margin-right: 0.3rem;
	}
	.star {
		color: var(--warn);
		margin-right: 0.2rem;
	}
	.tags {
		display: flex;
		gap: 0.3rem;
	}
	.tag {
		font: 600 10.5px/16px var(--sans);
		letter-spacing: 0.04em;
		border: 1px solid var(--line-strong);
		border-radius: 4px;
		padding: 0 0.35rem;
		color: var(--text-2);
	}
	.tag.size {
		font-family: var(--mono);
		font-weight: 500;
	}
	.tag.pending {
		border-color: var(--accent);
		color: var(--accent);
	}
	.inferred {
		font-style: italic;
	}
	.tag.bug {
		border-color: var(--danger);
		color: var(--danger);
	}
	.tag.warn {
		border-color: var(--warn);
		color: var(--warn);
	}
	.source {
		grid-column: 2 / -1;
		font-size: 12.5px;
		color: var(--text-3);
	}
	.waiting {
		color: var(--warn);
	}
	.nometa {
		color: var(--danger);
	}
	.body {
		padding: 0.25rem 0.25rem 1.25rem 7.25rem;
		font-size: 15px;
	}
	@media (max-width: 760px) {
		summary {
			grid-template-columns: auto minmax(0, 1fr);
		}
		.tags,
		.source {
			grid-column: 1 / -1;
		}
		.body {
			padding-left: 0.25rem;
		}
	}
</style>
