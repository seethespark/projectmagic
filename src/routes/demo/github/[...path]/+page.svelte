<script lang="ts">
	let { data } = $props();
</script>

<svelte:head><title>{data.title} · Project Magic demo</title></svelte:head>

<p class="small"><a href="/demo">← Overview</a></p>
<h1>{data.title}</h1>
{#if data.file}
	<p class="muted">
		In a real project this link opens {data.what} on GitHub. This is the text everything in the demo is
		read from, as an agent or a person would edit it.
	</p>
	<pre>{#each data.file.trimEnd().split('\n') as line, i (i)}<span id="L{i + 1}">{line || ' '}</span
			>{/each}</pre>
{:else}
	<p>
		In a real project this link opens {data.what} on GitHub. The demo’s repository is made up, so there
		is nothing more to see.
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
