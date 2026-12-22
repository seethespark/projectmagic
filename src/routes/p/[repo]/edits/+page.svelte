<script lang="ts">
	import { m } from '#lib/text.ts';
	import Words from '#lib/components/Words.svelte';
	import { ago } from '#lib/format.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const p = $derived(data.project);
	const a = $derived(data.approve);
	// Names from the files and GitHub: the same in every language.
	const SETTINGS_FILE = '.projectmagic.yml';
</script>

{#snippet fileName()}<code>{SETTINGS_FILE}</code>{/snippet}
{#snippet agentsLead()}<strong>{m.ui_project_with_this_on_nobody_else()}</strong>{/snippet}
{#snippet mergeName()}<b>{m.ui_project_merge()}</b>{/snippet}

<svelte:head><title>{m.project_review_title({ project: p.name })}</title></svelte:head>

<section class="text">
	<h2>{m.ui_team_edits_that_need_a_review()}</h2>
	{#if form?.done}<p class="flash" role="status">{form.done}</p>{/if}
	{#if form?.reason}<p class="flash error" role="alert">{form.reason}</p>{/if}

	<p>
		{m.project_review_how({ main: p.main })}
	</p>
	<p>{m.ui_project_it_approves_a_pull_request()}</p>
	<ul>
		<li>{m.ui_project_every_commit_on_it_is()}</li>
		<li>
			<Words message={m.project_review_only_files} parts={{ file: fileName }} />
		</li>
	</ul>
	<p>
		{m.ui_project_required_checks_must_still_pass()}
	</p>
	<p>
		<Words message={m.project_review_agents} parts={{ lead: agentsLead }} />
	</p>

	<p role="status">
		{!a.on
			? m.project_review_is_off()
			: !a.at
				? m.project_review_is_on()
				: a.by
					? m.project_review_on_by({ when: ago(a.at), name: a.by })
					: m.project_review_on_since({ when: ago(a.at) })}
	</p>
	<form method="POST">
		<input type="hidden" name="on" value={a.on ? '0' : '1'} />
		<button class="button" class:primary={!a.on}
			>{a.on ? m.project_review_stop() : m.project_review_approve()}</button
		>
	</form>
	{#if a.on && p.edits?.state === 'pending'}
		<p><Words message={m.project_review_press} parts={{ merge: mergeName }} /></p>
	{/if}
</section>

<style>
	.text {
		max-width: 42rem;
	}
	.text li {
		margin-bottom: 0.3rem;
	}
</style>
