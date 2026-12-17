<script lang="ts">
	// The demo (PM74): a made-up project, open to anyone. Its data is fixed (#lib/server/demo).
	import { page } from '$app/state';
	import PublicPage from '#lib/components/PublicPage.svelte';

	let { children } = $props();
</script>

<PublicPage wide>
	<div class="demo">
		<p class="banner">
			<span
				><strong>This is a demo.</strong> The company and its work are made up, and nothing here can be
				changed.</span
			>
			{#if !page.data.user}<a href="/signin">Use it on your own projects</a>{/if}
		</p>
		{@render children()}
	</div>
</PublicPage>

<style>
	.demo {
		min-height: 70vh;
		padding-bottom: 2rem;
	}
	.banner {
		display: flex;
		justify-content: space-between;
		flex-wrap: wrap;
		gap: 0.3rem 1rem;
		background: var(--surface-2);
		border-radius: var(--radius);
		padding: 0.55rem 0.9rem;
		margin: 0 0 1.5rem;
		font-size: 13.5px;
	}
</style>
