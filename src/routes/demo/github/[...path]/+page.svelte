<script lang="ts">
	import { m } from '#lib/text.ts';
	let { data } = $props();
</script>

<svelte:head><title>{m.ui_demo_page_title({ title: data.title })}</title></svelte:head>

<p class="small"><a href="/demo">{m.ui_demo_overview()}</a></p>
<h1>{data.title}</h1>
{#if data.file}
	<p class="muted">
		{m.ui_demo_opens_file({ what: data.what })}
	</p>
	<pre>{#each data.file.trimEnd().split('\n') as line, i (i)}<span id="L{i + 1}">{line || ' '}</span
			>{/each}</pre>
{:else}
	<p>
		{m.ui_demo_opens_nothing({ what: data.what })}
	</p>
{/if}

<style>
	h1 {
		font-size: 26px;
		overflow-wrap: anywhere;
	}
	pre {
		font: 12.5px/1.6 var(--mono);
		background: var(--card);
		border: 1px solid var(--line);
		border-radius: var(--radius);
		padding: 0.9rem 0;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
	pre span {
		display: block;
		padding: 0 1rem;
	}
	pre span:target {
		background: var(--surface-3);
	}
</style>
