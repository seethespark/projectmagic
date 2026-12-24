<!-- A new Backlog.md task (PM42 §6.3). Its id and file are made on saving, and its status is the
team's default. -->
<script lang="ts">
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import { m } from '#lib/text.ts';
	import type { NewTaskValues } from '#lib/core/task-edit.ts';

	let { form }: { form: { task?: NewTaskValues; message?: string; reauth?: boolean } | null } =
		$props();

	const values = $state(
		untrack(() => ({
			title: '',
			description: '',
			assignees: '',
			priority: '',
			labels: '',
			...form?.task
		}))
	);
	let busy = $state(false);
</script>

<svelte:head><title>{m.project_add_title({ project: page.data.project.name })}</title></svelte:head>

<h2>{m.ui_task_add()}</h2>

{#if form?.message}
	<p class="error" role="alert">
		{form.message}
		{#if form.reauth}<a href="/auth/github?next={encodeURIComponent(page.url.pathname)}"
				>{m.ui_team_sign_in_again()}</a
			>{/if}
	</p>
{/if}

<form
	method="POST"
	use:enhance={() => {
		busy = true;
		return async ({ update }) => {
			await update({ reset: false });
			busy = false;
		};
	}}
>
	<label>{m.ui_form_title()}<input name="title" bind:value={values.title} required /></label>
	<label
		>{m.ui_task_new_text()}<textarea name="description" rows="8" bind:value={values.description}
		></textarea></label
	>
	<label
		>{m.ui_task_assignees()}
		<textarea name="assignees" rows="2" bind:value={values.assignees}></textarea>
		<span class="muted small">{m.ui_task_one_per_line()}</span>
	</label>
	<label>{m.ui_task_priority()}<input name="priority" bind:value={values.priority} /></label>
	<label
		>{m.ui_task_labels()}
		<textarea name="labels" rows="2" bind:value={values.labels}></textarea>
		<span class="muted small">{m.ui_task_one_per_line()}</span>
	</label>
	<button class="button primary" disabled={busy} aria-busy={busy}
		>{busy ? m.ui_task_adding() : m.project_add()}</button
	>
</form>

<style>
	h2 {
		font-size: 28px;
		margin-bottom: 1rem;
	}
	form {
		display: grid;
		gap: 0.75rem;
		max-width: 60rem;
	}
	label {
		display: grid;
		gap: 0.25rem;
	}
	button {
		justify-self: start;
	}
	input,
	textarea {
		border: 1px solid var(--line-strong);
		background: var(--card);
		border-radius: var(--radius);
		padding: 0.4rem 0.55rem;
		width: 100%;
	}
	textarea {
		font-family: var(--mono);
		font-size: 13px;
	}
</style>
