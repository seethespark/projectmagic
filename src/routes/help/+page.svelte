<script lang="ts">
	// The index of the help (PM98): every page, by what it is for.
	import PublicPage from '#lib/components/PublicPage.svelte';
	import { m } from '#lib/text.ts';

	let { data } = $props();
	const GROUPS = [
		{ id: 'use', title: m.help_group_use },
		{ id: 'team', title: m.help_group_team },
		{ id: 'run', title: m.help_group_run }
	];
</script>

<svelte:head>
	<title>{m.help_head({ title: m.help_all() })}</title>
	<meta name="description" content={m.help_intro()} />
</svelte:head>

<PublicPage>
	<div class="help">
		<h1>{m.help()}</h1>
		<p class="muted">{m.help_intro()}</p>
		{#each GROUPS as g (g.id)}
			<section>
				<h2>{g.title()}</h2>
				<ul>
					{#each data.pages.filter((p) => p.group === g.id) as p (p.slug)}
						<li>
							<a href="/help/{p.slug}">{p.title}</a>
							{#if p.summary}<p class="muted small">{p.summary}</p>{/if}
						</li>
					{/each}
				</ul>
			</section>
		{/each}
	</div>
</PublicPage>

<style>
	.help {
		max-width: 44rem;
		padding: 2rem 0 3rem;
	}
	h1 {
		margin-bottom: 0.4rem;
	}
	h2 {
		margin: 2rem 0 0.6rem;
		font-size: 20px;
	}
	ul {
		list-style: none;
		padding: 0;
		margin: 0;
	}
	li {
		padding: 0.6rem 0;
		border-top: 1px solid var(--line);
	}
	li p {
		margin: 0.15rem 0 0;
	}
</style>
