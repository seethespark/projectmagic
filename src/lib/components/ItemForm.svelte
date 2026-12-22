<script lang="ts">
	import { m } from '#lib/text.ts';
	import { page } from '$app/state';
	import { renderMarkdown } from '#lib/core/render.ts';
	import { STATUSES, TYPES } from '#lib/core/meta.ts';

	interface Values {
		id: string;
		title: string;
		star: boolean;
		job: string;
		size: string;
		status: string;
		waiting: string;
		type: string;
		plan: string;
		branch: string;
		assignee: string;
		epic: string;
		body: string;
	}
	let {
		values,
		jobs,
		tasks,
		hasPlan = true,
		assignees = ['person', 'agent'],
		epics = [],
		idHint = null,
		idLocked = false
	}: {
		values: Values;
		jobs: string[];
		tasks: { number: string; title: string }[];
		hasPlan?: boolean;
		assignees?: string[];
		epics?: { id: string; title: string | null; label: string }[];
		idHint?: string | null;
		idLocked?: boolean;
	} = $props();

	// The form owns its values once open; a returned form after a refusal starts again from them.
	// svelte-ignore state_referenced_locally
	let v = $state({ ...values });
	let preview = $state(false);
	const html = $derived(preview ? renderMarkdown(v.body) : '');
	// Making an item built or done is accepting it, which not everyone who edits may do (PM70).
	const statuses = $derived(
		STATUSES.filter(
			(s) => page.data.project.canAccept || (s !== 'built' && s !== 'done') || s === v.status
		)
	);
	const showWaiting = $derived(['blocked', 'built'].includes(v.status) || !!v.waiting);
</script>

<div class="grid">
	<label>
		<span class="label">{m.ui_form_id()}</span>
		<input
			name="id"
			class="mono"
			bind:value={v.id}
			readonly={idLocked}
			required
			autocomplete="off"
		/>
		{#if idHint}<small class="muted">{idHint}</small>{/if}
	</label>
	<label class="wide">
		<span class="label">{m.ui_form_title()}</span>
		<input name="title" bind:value={v.title} required />
	</label>
	<label>
		<span class="label">{m.ui_form_status()}</span>
		<select name="status" bind:value={v.status}>
			{#each statuses as s (s)}<option value={s}>{s}</option>{/each}
		</select>
		<small class="muted">{m.ui_form_a_branch_or_pull_request()}</small>
	</label>
	<label>
		<span class="label">{m.ui_form_type()}</span>
		<select name="type" bind:value={v.type}>
			{#each TYPES as t (t)}<option value={t}>{t}</option>{/each}
			{#if v.type && !(TYPES as readonly string[]).includes(v.type)}<option value={v.type}
					>{v.type}</option
				>{/if}
		</select>
		<small class="muted">{m.ui_form_the_kind_of_work_feature()}</small>
	</label>
	<label>
		<span class="label">{m.ui_form_area()}</span>
		<input name="job" list="jobs" bind:value={v.job} autocomplete="off" />
		<datalist id="jobs"
			>{#each jobs as j (j)}<option value={j}></option>{/each}</datalist
		>
		<small class="muted">{m.ui_form_the_part_of_the_product()}</small>
	</label>
	<label>
		<span class="label">{m.ui_form_size()}</span>
		<input name="size" list="sizes" bind:value={v.size} autocomplete="off" />
		<datalist id="sizes"
			>{#each ['S', 'S–M', 'M', 'M–L', 'L'] as s (s)}<option value={s}></option>{/each}</datalist
		>
		<small class="muted">{m.ui_form_s_m_or_l_or()}</small>
	</label>
	<label>
		<span class="label">{m.ui_form_for()}</span>
		<input
			name="assignee"
			class="mono"
			list="assignees"
			bind:value={v.assignee}
			placeholder={m.ui_filter_anyone()}
			autocomplete="off"
		/>
		<datalist id="assignees"
			>{#each assignees as a (a)}<option value={a}></option>{/each}</datalist
		>
		<small class="muted">{m.ui_form_person_login_or_agent_claude()}</small>
	</label>
	<label>
		<span class="label">{m.ui_form_epic()}</span>
		<input
			name="epic"
			list="epics"
			bind:value={v.epic}
			placeholder={m.ui_form_none()}
			autocomplete="off"
		/>
		<datalist id="epics"
			>{#each epics as e, ix (ix)}<option value={e.id}>{e.label}</option>{/each}</datalist
		>
		<small class="muted"
			>{page.data.project.canEditFiles
				? m.ui_form_pick_or_type_an_epic()
				: m.ui_form_pick_an_epic()}</small
		>
	</label>
	<label class="check">
		<input type="checkbox" name="star" bind:checked={v.star} />
		<span
			>{m.ui_form_on_the_cut_line()}
			<small class="muted">{m.ui_form_needed_for_the_next_release()}</small></span
		>
	</label>
	{#if showWaiting}
		<label class="wide">
			<span class="label">{m.ui_form_waiting_on()}</span>
			<input name="waiting" bind:value={v.waiting} placeholder={m.ui_form_who_or_what_it_waits()} />
		</label>
	{:else}
		<input type="hidden" name="waiting" value={v.waiting} />
	{/if}
	{#if hasPlan}
		<label class="wide">
			<span class="label">{m.ui_form_plan_tasks()}</span>
			<input name="plan" list="tasks" bind:value={v.plan} placeholder="46, 49" autocomplete="off" />
			<datalist id="tasks"
				>{#each tasks as t, ix (ix)}<option value={t.number}>{t.title}</option>{/each}</datalist
			>
			<small class="muted">{m.ui_form_which_tasks_in_the_plan()}</small>
		</label>
	{:else}
		<input type="hidden" name="plan" value={v.plan} />
	{/if}
	<label class="wide">
		<span class="label">{m.ui_project_branch()}</span>
		<input
			name="branch"
			class="mono"
			bind:value={v.branch}
			placeholder={m.ui_form_feat_nw9_dxf_export()}
			autocomplete="off"
		/>
		<small class="muted">{m.ui_form_named_type_id_slug_such()}</small>
	</label>
</div>

<div class="body">
	<div class="tabs">
		<span class="label">{m.ui_form_body()}</span>
		<button type="button" class:on={!preview} onclick={() => (preview = false)}
			>{m.ui_form_write()}</button
		>
		<button type="button" class:on={preview} onclick={() => (preview = true)}
			>{m.ui_signin_preview()}</button
		>
	</div>
	<textarea name="body" bind:value={v.body} rows="16" class:hidden={preview}></textarea>
	{#if preview}<div class="prose preview">{@html html}</div>{/if}
</div>

<style>
	.grid {
		display: grid;
		grid-template-columns: repeat(4, minmax(0, 1fr));
		gap: 0.8rem 1rem;
	}
	label {
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
	}
	.wide {
		grid-column: span 2;
	}
	.check {
		flex-direction: row;
		align-items: center;
		gap: 0.5rem;
		padding-top: 1.2rem;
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
	.mono,
	textarea {
		font-family: var(--mono);
		font-size: 13px;
	}
	small {
		font-size: 12px;
	}
	.body {
		margin-top: 1.2rem;
	}
	.tabs {
		display: flex;
		align-items: center;
		gap: 0.4rem;
		margin-bottom: 0.4rem;
	}
	.tabs .label {
		margin-right: auto;
	}
	.tabs button {
		border: 1px solid var(--line);
		background: none;
		border-radius: var(--radius);
		padding: 0.15rem 0.6rem;
		cursor: pointer;
		font-size: 12.5px;
	}
	.tabs button.on {
		background: var(--surface-3);
	}
	textarea {
		line-height: 1.55;
		resize: vertical;
	}
	.hidden {
		display: none;
	}
	.preview {
		border: 1px solid var(--line);
		border-radius: var(--radius);
		padding: 0.8rem 1rem;
		min-height: 10rem;
		max-width: none;
	}
	@media (max-width: 760px) {
		.grid {
			grid-template-columns: 1fr 1fr;
		}
	}
</style>
