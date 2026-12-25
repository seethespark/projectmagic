<!-- A Backlog.md task's form (PM42 §6): the fields its file holds, in the team's own words. -->
<script lang="ts">
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import { m } from '#lib/text.ts';
	import Words from '#lib/components/Words.svelte';
	import type { DiffLine } from '#lib/core/diff.ts';
	import type { TaskValues } from '#lib/core/task-edit.ts';

	let {
		task,
		form
	}: {
		task: { values: TaskValues; base: string; statuses: string[] };
		form: {
			taskForm?: { values: TaskValues; base: string };
			conflict?: { theirs?: DiffLine[] | null; mine?: DiffLine[] | null };
			openCriteria?: boolean;
			changed?: boolean;
			message?: string;
		} | null;
	} = $props();

	// Taken once, so a background reload doesn't replace what is being typed.
	const opened = untrack(() => task);
	const values = $state(untrack(() => ({ ...(form?.taskForm?.values ?? task.values) })));
	const base = $derived(form?.taskForm?.base ?? opened.base);
	const statuses = opened.statuses.includes(opened.values.status)
		? opened.statuses
		: [opened.values.status, ...opened.statuses];
	let busy = $state(false);
	const id = $derived(page.params.id!);
	let removing = $state(false);
	const itemHref = $derived(`/p/${page.params.repo}/i/${encodeURIComponent(id)}`);
</script>

{#snippet idName()}<code>{id}</code>{/snippet}
{#snippet keepName()}<strong>{m.ui_project_keep_yours()}</strong>{/snippet}
{#snippet reopenLink()}<a href="{itemHref}/edit" data-sveltekit-reload
		>{m.ui_project_reopen_the_form()}</a
	>{/snippet}
{#snippet takeName()}<strong>{m.ui_project_take_theirs()}</strong>{/snippet}
{#snippet diff(lines: DiffLine[])}<pre class="diff">{#each lines as l, i (i)}<span class={l.kind}
				>{l.kind === 'add' ? '+ ' : l.kind === 'del' ? '- ' : '  '}{l.text}
</span>{/each}</pre>{/snippet}

<svelte:head
	><title>{m.project_edit_title({ name: id, project: page.data.project.name })}</title></svelte:head
>

<h2><Words message={m.project_edit_heading} parts={{ name: idName }} /></h2>

{#if form?.message}
	<p class="error" role="alert">
		{form.message}
		{#if form.changed}{@render reopenLink()}{/if}
	</p>
{/if}

{#if form?.conflict}
	<section role="alert">
		<p><strong>{m.project_item_changed({ id })}</strong> {m.project_nothing_saved()}</p>
		{#if form.conflict.theirs}
			<p class="small">{m.ui_project_what_changed_on_main()}</p>
			{@render diff(form.conflict.theirs)}
		{/if}
		{#if form.conflict.mine}
			<p class="small">{m.ui_project_what_your_edit_would_change()}</p>
			{@render diff(form.conflict.mine)}
		{/if}
		<p class="small">
			<Words
				message={m.project_conflict_how}
				parts={{ keep: keepName, reopen: reopenLink, take: takeName }}
			/>
		</p>
	</section>
{/if}

<form
	method="POST"
	action="?/save"
	class="panel"
	use:enhance={() => {
		busy = true;
		return async ({ update }) => {
			await update({ reset: false });
			busy = false;
		};
	}}
>
	<input type="hidden" name="base" value={base} />
	<input type="hidden" name="was" value={JSON.stringify(opened.values)} />
	<label>{m.ui_form_title()}<input name="title" bind:value={values.title} required /></label>
	<label
		>{m.ui_form_status()}
		<select name="status" bind:value={values.status}>
			{#each statuses as s (s)}<option value={s}>{s}</option>{/each}
		</select>
	</label>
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
	<label
		>{m.ui_task_text()}<textarea name="body" rows="20" bind:value={values.body}></textarea></label
	>
	<!-- Only while finishing is what's chosen, so it never holds up another save. -->
	{#if form?.openCriteria && values.status === opened.statuses.at(-1)}
		<label class="check"
			><input
				type="checkbox"
				name="allowOpen"
				value="1"
				required
			/>{m.ui_task_finish_anyway()}</label
		>
	{/if}
	<button class="button primary" disabled={busy} aria-busy={busy}
		>{busy ? m.ui_task_saving() : form?.conflict ? m.project_save_mine() : m.ui_task_save()}</button
	>
</form>

<form method="POST" action="?/remove" use:enhance class="remove">
	<!-- The file as the form opened it, so one changed since is not archived unseen. -->
	<input type="hidden" name="base" value={opened.base} />
	{#if !removing}
		<button type="button" class="button" onclick={() => (removing = true)}
			>{m.ui_task_remove({ id })}</button
		>
	{:else}
		<p class="small">{m.ui_task_remove_how()}</p>
		<label class="check"
			><input type="checkbox" name="confirm" value="yes" required />{m.project_mean_it()}</label
		>
		<button class="button">{m.ui_task_remove({ id })}</button>
	{/if}
</form>

<style>
	.remove {
		margin-top: 1.5rem;
	}
	form {
		display: grid;
		gap: 0.75rem;
	}
	label {
		display: grid;
		gap: 0.25rem;
	}
	.check {
		display: flex;
		gap: 0.5rem;
		align-items: center;
	}
	button {
		justify-self: start;
	}
	input:not([type='checkbox']),
	select,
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
	.diff {
		overflow-x: auto;
	}
	.diff .add {
		color: var(--ok, green);
	}
	.diff .del {
		color: var(--error, #b00);
	}
</style>
