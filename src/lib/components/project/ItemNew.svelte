<script lang="ts">
	import { m } from '#lib/text.ts';
	import Words from '#lib/components/Words.svelte';
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import { untrack } from 'svelte';
	import ItemForm from '#lib/components/ItemForm.svelte';
	import type { ItemFormValues } from '#lib/server/item-form.ts';
	import type { ActionData, PageData } from '../../../routes/p/[repo]/new/$types';

	let {
		data,
		form
	}: {
		data: Extract<PageData, { task: null }>;
		form: (ActionData & { values?: ItemFormValues }) | null;
	} = $props();
	// The form keeps what it opened with. A background reload (the batch timer, a sync) hands this
	// page new data, and rebuilding the form from it would wipe what is being typed (PM66). So the
	// values are taken again only when the query changes (?bug, ?epic), or on reopening after a refusal.
	// svelte-ignore state_referenced_locally
	let opened = $state.raw({ key: page.url.search, values: data.values, hadForm: false });
	$effect.pre(() => {
		const key = page.url.search;
		const hasForm = !!form;
		const o = untrack(() => opened);
		if (key !== o.key || (o.hadForm && !hasForm)) {
			opened = { key, values: data.values, hadForm: false };
		} else if (hasForm !== o.hadForm) {
			opened = { ...o, hadForm: hasForm };
		}
	});
	const values = $derived(form?.values ?? opened.values);
	// Adding commits, merges and syncs, which takes seconds: say so (PM17).
	let adding = $state(false);
	// Names from the files and GitHub: the same in every language.
	const EDITS_BRANCH = 'projectmagic';
	const TYPE_BUG = 'Type: bug';
</script>

{#snippet bugType()}<code>{TYPE_BUG}</code>{/snippet}
{#snippet mainName()}<code>{page.data.project.main}</code>{/snippet}
{#snippet editsName()}<code>{EDITS_BRANCH}</code>{/snippet}

<svelte:head><title>{m.project_add_title({ project: page.data.project.name })}</title></svelte:head>

<h2>{data.bugs ? m.project_add_bug() : m.project_add_item()}</h2>
{#if data.bugs}
	<p class="muted small">
		{#if data.hasBugsFile}{m.ui_project_it_goes_in_the_bugs()}{:else}<Words
				message={m.project_no_bugs_file}
				parts={{ type: bugType }}
			/>{/if}
		<a href="/p/{page.params.repo}/new">{m.ui_project_add_an_item_instead()}</a>.
	</p>
{:else if data.hasBugsFile}
	<p class="muted small">
		<a href="/p/{page.params.repo}/new?bug=1">{m.ui_project_add_a_bug_instead()}</a
		>{m.project_in_bugs_file()}
	</p>
{/if}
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
	class="panel"
	use:enhance={() => {
		adding = true;
		return async ({ update }) => {
			await update({ reset: false });
			adding = false;
		};
	}}
>
	{#if data.bugs}<input type="hidden" name="bug" value="1" />{/if}
	{#key values}
		<ItemForm
			{values}
			jobs={data.jobs}
			tasks={data.tasks}
			hasPlan={data.hasPlan}
			assignees={data.assignees}
			epics={data.epics}
			idHint={m.project_id_hint({ id: data.suggested })}
		/>
	{/key}
	<div class="where">
		<label>
			<span class="label">{m.ui_project_section()}</span>
			<select name="section">
				{#each data.sections as sec (sec.index)}
					<option value={sec.index} selected={sec.index === data.section}>{sec.title}</option>
				{/each}
			</select>
		</label>
		<label>
			<span class="label">{m.ui_project_position()}</span>
			<select name="at">
				<option value="end">{m.ui_project_at_the_end_lowest_priority()}</option>
				<option value="start">{m.ui_project_at_the_top()}</option>
			</select>
		</label>
	</div>
	<div class="foot">
		<p class="muted small">
			<Words message={m.project_commits_as_you} parts={{ main: mainName, branch: editsName }} />
		</p>
		<button class="button primary" disabled={adding} aria-busy={adding}
			>{adding ? m.project_adding() : m.project_add()}</button
		>
	</div>
</form>

<style>
	h2 {
		font-size: 28px;
		margin-bottom: 1rem;
	}
	.panel {
		background: var(--card);
		border: 1px solid var(--line);
		border-radius: 10px;
		padding: 1rem 1.2rem;
		max-width: 60rem;
		align-items: stretch;
	}
	.where {
		display: flex;
		gap: 1rem;
		margin-top: 1rem;
		flex-wrap: wrap;
	}
	.where label {
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
	}
	select {
		border: 1px solid var(--line-strong);
		background: var(--card);
		border-radius: var(--radius);
		padding: 0.35rem;
	}
	.foot {
		display: flex;
		justify-content: space-between;
		align-items: center;
		margin-top: 1rem;
		gap: 1rem;
	}
	.small {
		font-size: 12.5px;
	}
	.message {
		background: var(--del-bg);
		color: var(--danger);
		padding: 0.6rem 0.9rem;
		border-radius: var(--radius);
		max-width: 60rem;
	}
</style>
