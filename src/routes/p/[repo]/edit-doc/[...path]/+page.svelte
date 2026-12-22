<script lang="ts">
	import { m } from '#lib/text.ts';
	import Words from '#lib/components/Words.svelte';
	import { enhance } from '$app/forms';
	import { page } from '$app/state';

	let { data, form } = $props();
	const repo = $derived(page.params.repo!);
	// svelte-ignore state_referenced_locally
	let text = $state(form?.text ?? data.text);
	// The text the box opened with, to notice a change on main since (a conflict returns the new one).
	// Not `data.text` itself: a background reload brings main's newer text, and using that as the base
	// would save over the change without a warning (BUG4).
	// svelte-ignore state_referenced_locally
	const opened = data.text;
	const base = $derived(form?.base ?? opened);
	let saving = $state(false);
	// Names from the files and GitHub: the same in every language.
	const EDITS_BRANCH = 'projectmagic';
</script>

{#snippet pathName()}<code>{data.path}</code>{/snippet}
{#snippet mainName()}<code>{page.data.project.main}</code>{/snippet}
{#snippet editsName()}<code>{EDITS_BRANCH}</code>{/snippet}

<svelte:head
	><title>{m.project_edit_title({ name: data.path, project: page.data.project.name })}</title
	></svelte:head
>

<h2><Words message={m.project_edit_heading} parts={{ name: pathName }} /></h2>
{#if form?.message}
	<p class="message" role="alert">
		{form.message}
		{#if form.reauth}<a href="/auth/github?next={encodeURIComponent(page.url.pathname)}"
				>{m.ui_team_sign_in_again()}</a
			>{/if}
	</p>
{/if}

<form
	method="POST"
	action="?/save"
	use:enhance={() => {
		saving = true;
		return async ({ update }) => {
			await update({ reset: false });
			saving = false;
		};
	}}
>
	<input type="hidden" name="base" value={base} />
	<textarea
		name="text"
		bind:value={text}
		rows="32"
		spellcheck="true"
		aria-label={m.ui_project_document()}></textarea>
	<div class="foot">
		<p class="muted small">
			<Words message={m.project_commits_as_you} parts={{ main: mainName, branch: editsName }} />
		</p>
		<a class="button" href="/p/{repo}/docs/{data.path}">{m.ui_project_cancel()}</a>
		<button class="button primary" disabled={saving} aria-busy={saving}
			>{saving ? m.project_saving() : m.project_save()}</button
		>
	</div>
</form>

<style>
	h2 {
		font-size: 24px;
		margin-bottom: 0.8rem;
	}
	textarea {
		width: 100%;
		font: 13.5px/1.5 var(--mono);
		padding: 0.8rem;
		border: 1px solid var(--line);
		border-radius: 8px;
		background: var(--card);
		color: inherit;
		resize: vertical;
	}
	.foot {
		display: flex;
		align-items: center;
		gap: 0.8rem;
		margin-top: 0.8rem;
	}
	.foot p {
		margin-right: auto;
	}
	.small {
		font-size: 12.5px;
	}
	.message {
		color: var(--danger);
	}
</style>
