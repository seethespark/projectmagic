<script lang="ts">
	// One help page (PM98), rendered on the server from help/<page>.md.
	import PublicPage from '#lib/components/PublicPage.svelte';
	import { m } from '#lib/text.ts';

	let { data } = $props();
</script>

<svelte:head><title>{m.help_head({ title: data.help.title })}</title></svelte:head>

<PublicPage>
	<p class="crumb small"><a href="/help">{m.help_all()}</a></p>
	<div class="columns">
		<article class="prose">{@html data.help.html}</article>
		{#if data.help.toc.length > 1}
			<nav aria-label={m.help_on_this_page()}>
				<p class="label">{m.help_on_this_page()}</p>
				{#each data.help.toc as t (t.id)}<a href="#{t.id}">{t.text}</a>{/each}
			</nav>
		{/if}
	</div>
</PublicPage>

<style>
	.crumb {
		margin: 1.5rem 0 0;
	}
	.columns {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 14rem;
		gap: 2.5rem;
		align-items: start;
		padding-bottom: 3rem;
	}
	.prose :global(h1) {
		margin-top: 0.5rem;
	}
	/* Clear of the header that stays at the top when signed in. */
	.prose :global(h2) {
		scroll-margin-top: 4.5rem;
	}
	nav {
		position: sticky;
		top: 4.5rem;
		display: flex;
		flex-direction: column;
		gap: 0.35rem;
		margin-top: 1rem;
		font-size: 13px;
	}
	nav a {
		color: var(--text-2);
		text-decoration: none;
	}
	nav a:hover {
		color: var(--text);
	}
	nav p {
		margin: 0;
	}
	@media (max-width: 900px) {
		.columns {
			grid-template-columns: minmax(0, 1fr);
		}
		nav {
			display: none;
		}
	}
</style>
