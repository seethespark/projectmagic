<script lang="ts">
	// What an empty List or Board says instead of its filters and columns (PM79).
	import { page } from '$app/state';
	import { firstItemPrompt } from '#lib/core/scaffold.ts';
	import { plural } from '#lib/format.ts';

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
	<h2>{shipped ? 'Nothing left in the backlog' : 'No items yet'}</h2>
	{#if notes}
		<p>
			The backlog has {plural(notes, 'heading')} without an id, so Project Magic reads {notes === 1
				? 'it as a note'
				: 'them as notes'}. An item’s heading starts with an id, such as <code>### AB1 Title</code>.
		</p>
	{/if}
	{#if project.canEdit}
		<p>
			An item is one piece of work: a feature, a chore or a bug. Add {shipped
				? 'the next one'
				: 'the first one'} here, or ask your coding agent to fill the backlog for you.
		</p>
		<a class="button primary" href="{project.base}/new"
			>{shipped ? 'Add an item' : 'Add the first item'}</a
		>
		<div class="agent">
			<h3 id="agent-prompt">Or give this to your coding agent</h3>
			<blockquote aria-labelledby="agent-prompt">{firstItemPrompt()}</blockquote>
			<div class="copy">
				<button type="button" class="button" onclick={copy}>Copy</button>
				<span class="muted small" role="status"
					>{copied === 'yes'
						? 'Copied'
						: copied === 'no'
							? 'Couldn’t copy. Select the text instead.'
							: ''}</span
				>
			</div>
			<p class="muted small">Its items appear here once the pull request is merged.</p>
		</div>
	{:else}
		<p>Work appears here once someone who can edit this project adds it.</p>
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
