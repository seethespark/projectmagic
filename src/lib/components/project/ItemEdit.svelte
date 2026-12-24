<script lang="ts">
	import { m } from '#lib/text.ts';
	import Words from '#lib/components/Words.svelte';
	import { enhance, type SubmitFunction } from '$app/forms';
	import { page } from '$app/state';
	import { untrack } from 'svelte';
	import ItemForm from '#lib/components/ItemForm.svelte';

	import type { ActionData, PageData } from '../../../routes/p/[repo]/i/[id]/edit/$types';

	let { data, form }: { data: Extract<PageData, { task: null }>; form: ActionData } = $props();
	const repo = $derived(page.params.repo!);
	const id = $derived(page.params.id!);
	// The form keeps what it opened with. A background reload (the batch timer, a sync) hands this page
	// new data, and rebuilding the boxes from it would wipe what is being typed and swap the conflict
	// base for a newer one. So it is taken again only for another item, or on reopening after a refusal.
	// svelte-ignore state_referenced_locally
	let opened = $state.raw({ id, values: data.values, base: data.base, hadForm: false });
	$effect.pre(() => {
		const hasForm = !!form;
		const o = untrack(() => opened);
		if (id !== o.id || (o.hadForm && !hasForm)) {
			opened = { id, values: data.values, base: data.base, hadForm: false };
		} else if (hasForm !== o.hadForm) {
			opened = { ...o, hadForm: hasForm };
		}
	});
	const values = $derived(form?.values ?? opened.values);
	const base = $derived(form?.base ?? opened.base);
	const conflict = $derived(form?.conflict ?? null);
	const others = $derived(data.items.filter((i) => i.id !== id));
	let removing = $state(false);
	// Each action commits, merges and syncs, which takes seconds: say which is under way (PM17).
	let busy = $state<'save' | 'move' | 'remove' | null>(null);
	const track =
		(action: 'save' | 'move' | 'remove'): SubmitFunction =>
		() => {
			busy = action;
			return async ({ update }) => {
				await update({ reset: false });
				busy = null;
			};
		};
	// Names from the files and GitHub: the same in every language.
	const EDITS_BRANCH = 'projectmagic';
</script>

{#snippet idName()}<code>{id}</code>{/snippet}
{#snippet keepName()}<strong>{m.ui_project_keep_yours()}</strong>{/snippet}
{#snippet reopenLink()}<a href="/p/{repo}/i/{encodeURIComponent(id)}/edit"
		>{m.ui_project_reopen_the_form()}</a
	>{/snippet}
{#snippet takeName()}<strong>{m.ui_project_take_theirs()}</strong>{/snippet}
{#snippet mainName()}<code>{page.data.project.main}</code>{/snippet}
{#snippet editsName()}<code>{EDITS_BRANCH}</code>{/snippet}

<svelte:head
	><title>{m.project_edit_title({ name: id, project: page.data.project.name })}</title></svelte:head
>

<div class="head">
	<h2><Words message={m.project_edit_heading} parts={{ name: idName }} /></h2>
	<a class="button" href="/p/{repo}/i/{encodeURIComponent(id)}">{m.ui_project_cancel()}</a>
</div>

{#if form?.message}
	<p class="message" role="alert">
		{form.message}
		{#if form.reauth}<a href="/auth/github?next={encodeURIComponent(page.url.pathname)}"
				>{m.ui_team_sign_in_again()}</a
			>{/if}
	</p>
{/if}

{#if conflict}
	<section class="conflict" role="alert">
		<p><strong>{m.project_item_changed({ id })}</strong> {m.project_nothing_saved()}</p>
		{#if conflict.theirs}
			<p class="small">{m.ui_project_what_changed_on_main()}</p>
			<pre class="diff">{#each conflict.theirs as l, i (i)}<span class={l.kind}
						>{l.kind === 'add' ? '+ ' : l.kind === 'del' ? '- ' : '  '}{l.text}
</span>{/each}</pre>
		{:else}
			<p class="small">{m.ui_project_it_has_been_removed_from()}</p>
		{/if}
		<p class="small">{m.ui_project_what_your_edit_would_change()}</p>
		<pre class="diff">{#each conflict.mine as l, i (i)}<span class={l.kind}
					>{l.kind === 'add' ? '+ ' : l.kind === 'del' ? '- ' : '  '}{l.text}
</span>{/each}</pre>
		<p class="small">
			<Words
				message={m.project_conflict_how}
				parts={{ keep: keepName, reopen: reopenLink, take: takeName }}
			/>
		</p>
	</section>
{/if}

<form method="POST" action="?/save" class="panel" use:enhance={track('save')}>
	<input type="hidden" name="base" value={base} />
	{#key values}<ItemForm
			{values}
			jobs={data.jobs}
			tasks={data.tasks}
			hasPlan={data.hasPlan}
			assignees={data.assignees}
			epics={data.epics}
		/>{/key}
	<div class="foot">
		<p class="muted small">
			<Words
				message={page.data.project.canEditFiles
					? m.project_commits_merged_as_you
					: m.project_commits_merged_named}
				parts={{ main: mainName, branch: editsName }}
			/>
		</p>
		<button class="button primary" disabled={!!busy} aria-busy={busy === 'save'}
			>{busy === 'save'
				? m.project_saving()
				: conflict
					? m.project_save_mine()
					: m.project_save()}</button
		>
	</div>
</form>

<div class="side">
	<form method="POST" action="?/move" class="panel" use:enhance={track('move')}>
		<div class="label">{m.ui_project_move()}</div>
		<select name="to" required>
			<option value="">{m.ui_project_choose_a_place()}</option>
			{#each data.sections as sec (sec.index)}
				<optgroup label={sec.title}>
					<option value="start:{sec.index}">{m.project_top_of({ section: sec.title })}</option>
					{#each others.filter((o) => o.section === sec.index) as o, ix (ix)}
						<option value="after:{o.id}"
							>{m.project_after({ id: o.id, title: o.title.slice(0, 50) })}</option
						>
					{/each}
				</optgroup>
			{/each}
		</select>
		<button class="button" disabled={!!busy} aria-busy={busy === 'move'}
			>{busy === 'move' ? m.project_moving() : m.ui_project_move()}</button
		>
	</form>

	<form method="POST" action="?/remove" class="panel danger" use:enhance={track('remove')}>
		<div class="label">{m.ui_team_remove()}</div>
		{#if !removing}
			<button type="button" class="button" onclick={() => (removing = true)}
				>{m.project_remove_item({ id })}</button
			>
		{:else}
			{#if page.data.project.canAccept}<label
					><input type="radio" name="mode" value="done" checked />
					{m.project_mark_done()}</label
				>{/if}
			<label
				><input type="radio" name="mode" value="delete" checked={!page.data.project.canAccept} />
				{m.project_delete_now()}</label
			>
			<label
				><input type="checkbox" name="confirm" value="yes" required /> {m.project_mean_it()}</label
			>
			<button class="button" disabled={!!busy} aria-busy={busy === 'remove'}
				>{busy === 'remove' ? m.project_removing() : m.ui_team_remove()}</button
			>
		{/if}
	</form>
</div>

<style>
	.head {
		display: flex;
		justify-content: space-between;
		align-items: center;
		margin-bottom: 1rem;
	}
	h2 {
		font-size: 28px;
	}
	.panel {
		background: var(--card);
		border: 1px solid var(--line);
		border-radius: 10px;
		padding: 1rem 1.2rem;
		margin-bottom: 1rem;
		max-width: 60rem;
		align-items: stretch;
	}
	.foot {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 1rem;
		margin-top: 1rem;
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
	.conflict {
		background: var(--warn-bg);
		border-radius: 10px;
		padding: 0.8rem 1.1rem;
		margin-bottom: 1rem;
		max-width: 60rem;
	}
	.diff {
		background: var(--card);
		border-radius: var(--radius);
		padding: 0.5rem 0;
		font: 12px/1.5 var(--mono);
		white-space: pre-wrap;
		max-height: 18rem;
		overflow: auto;
	}
	.diff span {
		display: block;
		padding: 0 0.7rem;
	}
	.diff .add {
		background: var(--add-bg);
	}
	.diff .del {
		background: var(--del-bg);
	}
	.side {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(18rem, 1fr));
		gap: 1rem;
		max-width: 60rem;
	}
	.side .panel {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		align-items: start;
		margin: 0;
	}
	.side select {
		width: 100%;
		border: 1px solid var(--line-strong);
		background: var(--card);
		border-radius: var(--radius);
		padding: 0.3rem;
	}
	.side label {
		font-size: 13px;
	}
</style>
