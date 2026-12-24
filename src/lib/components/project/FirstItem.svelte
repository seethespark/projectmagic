<script lang="ts">
	import Words from '#lib/components/Words.svelte';
	import { m } from '#lib/text.ts';
	// What an empty List or Board says instead of its filters and columns (PM79).
	import { page } from '$app/state';
	import { firstItemPrompt } from '#lib/core/scaffold.ts';

	let { notes = 0 }: { /** Headings in the backlog that have no id. */ notes?: number } = $props();
	const project = $derived(page.data.project);
	const shipped = $derived(project.counts.done > 0);
	let copied = $state<'yes' | 'no' | null>(null);
	async function copy() {
		try {
			await navigator.clipboard.writeText(firstItemPrompt());
			copied = 'yes';
		} catch {
			copied = 'no';
		}
	}
</script>

<section class="panel first">
	<h2>{shipped ? m.ui_first_nothing_left() : m.ui_first_no_items()}</h2>
	{#if notes}
		{#snippet example()}<code>{m.ui_first_ab1_title()}</code>{/snippet}
		<p>
			<Words message={m.ui_first_notes} parts={{ example }} values={{ count: notes }} />
		</p>
	{/if}
	{#if project.canEdit}
		<p>
			{shipped ? m.ui_first_what_next() : m.ui_first_what_first()}
		</p>
		<a class="button primary" href="{project.base}/new"
			>{shipped ? m.ui_first_add_an_item() : m.ui_first_add_the_first()}</a
		>
		<div class="agent">
			<h3 id="agent-prompt">{m.ui_first_or_give_this_to_your()}</h3>
			<blockquote aria-labelledby="agent-prompt">{firstItemPrompt()}</blockquote>
			<div class="copy">
				<button type="button" class="button" onclick={copy}>{m.ui_first_copy()}</button>
				<span class="muted small" role="status"
					>{copied === 'yes'
						? m.ui_first_copied()
						: copied === 'no'
							? m.ui_first_couldnt_copy()
							: ''}</span
				>
			</div>
			<p class="muted small">{m.ui_first_its_items_appear_here_once()}</p>
		</div>
	{:else if project.canAddTasks}
		<a class="button primary" href="{project.base}/new">{m.ui_task_add()}</a>
	{:else}
		<p>{m.ui_first_work_appears_here_once_someone()}</p>
	{/if}
</section>

<style>
	.first {
		max-width: 42rem;
		margin-bottom: 1rem;
	}
	h2 {
		font-size: 20px;
		line-height: 1.25;
		margin: 0;
	}
	h3 {
		font: 600 13.5px var(--sans);
		margin: 0;
	}
	.agent {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 0.6rem;
		margin-top: 0.4rem;
		padding-top: 1rem;
		border-top: 1px solid var(--line);
		width: 100%;
	}
	blockquote {
		margin: 0;
		padding: 0.7rem 0.9rem;
		background: var(--surface-1);
		border-radius: var(--radius);
		font-size: 14px;
		overflow-wrap: anywhere;
	}
	.copy {
		display: flex;
		align-items: center;
		gap: 0.6rem;
	}
	.small {
		font-size: 12.5px;
	}
</style>
