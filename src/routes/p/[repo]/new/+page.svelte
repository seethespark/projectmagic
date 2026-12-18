<script lang="ts">
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import { untrack } from 'svelte';
	import ItemForm from '#lib/components/ItemForm.svelte';

	let { data, form } = $props();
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
</script>

<svelte:head><title>Add an item · {page.data.project.name}</title></svelte:head>

<h2>{data.bugs ? 'Add a bug' : 'Add an item'}</h2>
{#if data.bugs}
	<p class="muted small">
		{#if data.hasBugsFile}It goes in the bugs file.{:else}This project has no bugs file, so it goes
			in the backlog with <code>Type: bug</code>.{/if}
		<a href="/p/{page.params.repo}/new">Add an item instead</a>.
	</p>
{:else if data.hasBugsFile}
	<p class="muted small">
		<a href="/p/{page.params.repo}/new?bug=1">Add a bug instead</a>, in the bugs file.
	</p>
{/if}
{#if form?.message}
	<p class="message" role="alert">
		{form.message}
		{#if form.reauth}<a href="/auth/github?next={encodeURIComponent(page.url.pathname)}"
				>Sign in again</a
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
			idHint="Next free: {data.suggested}. Or a plan task’s number, to add its reasoning."
		/>
	{/key}
	<div class="where">
		<label>
			<span class="label">Section</span>
			<select name="section">
				{#each data.sections as sec (sec.index)}
					<option value={sec.index} selected={sec.index === data.section}>{sec.title}</option>
				{/each}
			</select>
		</label>
		<label>
			<span class="label">Position</span>
			<select name="at">
				<option value="end">At the end (lowest priority in it)</option>
				<option value="start">At the top</option>
			</select>
		</label>
	</div>
	<div class="foot">
		<p class="muted small">
			Commits to <code>{page.data.project.main}</code> through the <code>projectmagic</code> branch, as
			you.
		</p>
		<button class="button primary" disabled={adding} aria-busy={adding}
			>{adding ? 'Adding…' : 'Add'}</button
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
