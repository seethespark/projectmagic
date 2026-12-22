<script lang="ts">
	import Words from '#lib/components/Words.svelte';
	import { m } from '#lib/text.ts';
	import PublicPage from '#lib/components/PublicPage.svelte';
	import { CONTACT, REPO } from '#lib/site.ts';
</script>

<svelte:head>
	<title>{m.ui_about_about_project_magic()}</title>
	<meta name="description" content={m.ui_about_description()} />
</svelte:head>

<PublicPage>
	<article class="prose">
		<h1>{m.ui_about_about_project_magic_2()}</h1>
		<p>
			{m.ui_about_project_magic_keeps_the_backlog()}
		</p>

		<h2>{m.ui_about_who_builds_it()}</h2>
		{#snippet file()}<code>{m.ui_about_backlog_md()}</code>{/snippet}
		<p><Words message={m.ui_about_built_by} parts={{ file }} /></p>
		<blockquote>
			<p>
				{m.ui_about_i_found_that_legacy_backlog()}
			</p>
			<footer>{m.ui_about_nick_whiteley_founder()}</footer>
		</blockquote>

		<h2 id="running-it">{m.ui_about_for_the_people_who_run()}</h2>
		<p>
			{m.ui_about_when_something_breaks_a_teams()}
		</p>
		<p>
			{m.ui_about_someone_whose_edit_fails_is()}
		</p>

		<h2>{m.ui_about_open_source()}</h2>
		{#snippet own()}<a href="/#self-host">{m.ui_about_run_your_own_copy()}</a>{/snippet}
		{#snippet repository()}<a href={REPO}>{m.ui_about_the_repository_on_github()}</a>{/snippet}
		<p><Words message={m.ui_about_licence} parts={{ own, repository }} /></p>

		<h2>{m.ui_about_get_in_touch()}</h2>
		{#snippet contact()}<a href="mailto:{CONTACT}">{CONTACT}</a>{/snippet}
		<p><Words message={m.ui_about_write_to} parts={{ contact }} /></p>
	</article>
</PublicPage>

<style>
	.prose {
		max-width: 44rem;
		padding: 2rem 0 3rem;
	}
	.prose h1 {
		font-size: clamp(32px, 4vw, 44px);
		margin-bottom: 1.2rem;
	}
	.prose h2 {
		font-size: 24px;
		margin: 2rem 0 0.5rem;
	}
	blockquote {
		margin: 1.5rem 0;
		padding-left: 1.2rem;
		border-left: 3px solid var(--line-strong);
	}
	blockquote p {
		font-style: italic;
	}
	blockquote footer {
		font-size: 14px;
		color: var(--text-3);
	}
	.prose p {
		font: 17px/1.65 var(--serif);
		color: var(--text-2);
	}
</style>
