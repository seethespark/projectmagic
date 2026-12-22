<script lang="ts">
	import { m } from '#lib/text.ts';
	import { ago } from '#lib/format.ts';

	let { data } = $props();
</script>

<svelte:head><title>{m.ui_activity_activity_project_magic()}</title></svelte:head>

<h1>{m.ui_shell_activity()}</h1>
<p class="muted">
	{m.ui_activity_the_last_14_days_across()}
</p>

{#if data.failed.length}
	<section class="failed" role="alert">
		<h2>{m.ui_activity_your_edits_that_didnt_save()}</h2>
		<ul>
			{#each data.failed as f (f.at + f.item)}
				<li>
					<span class="muted small">{ago(f.at, data.now)}</span>
					{f.op}
					<a href="/p/{f.repo}/i/{encodeURIComponent(f.item)}"><code>{f.item}</code></a>:
					{f.error}
				</li>
			{/each}
		</ul>
		<p class="muted small">
			{m.ui_activity_nothing_of_these_reached_github()}
		</p>
	</section>
{/if}

{#each data.groups as g (g.repo + (g.itemId ?? ''))}
	<section>
		<h2>
			<a href="/p/{g.repo}">{g.project}</a>
			{#if g.itemId}
				<a href="/p/{g.repo}/i/{encodeURIComponent(g.itemId)}"><code>{g.itemId}</code></a>
				{g.itemTitle ?? ''}
			{:else}
				<span class="muted">{m.ui_activity_not_linked_to_an_item()}</span>
			{/if}
		</h2>
		<ul>
			{#each g.events as e (e.at + e.text + e.branch)}
				<li>
					<span class="muted small">{ago(e.at, data.now)}</span>
					{#if e.kind === 'shipped'}<strong>{e.text}</strong>{:else}{e.text}{/if}
					{#if e.branch}<code class="small">{e.branch}</code>{/if}
					{#if e.pr}<span class="muted small">{m.ui_evidence_pr({ number: e.pr })}</span>{/if}
				</li>
			{/each}
		</ul>
	</section>
{:else}
	<p class="muted">{m.ui_activity_nothing_in_the_last_14()}</p>
{/each}

<style>
	.failed {
		border-left: 4px solid var(--danger);
		padding-left: 0.8rem;
		overflow-wrap: anywhere;
	}

	section {
		margin-bottom: 1.2rem;
	}
	h2 {
		font: 18px var(--serif);
		margin: 0 0 0.3rem;
	}
	ul {
		list-style: none;
		padding: 0;
		margin: 0;
	}
	li {
		padding: 0.25rem 0;
		border-bottom: 1px solid var(--line);
	}
	.small {
		font-size: 12.5px;
	}
</style>
