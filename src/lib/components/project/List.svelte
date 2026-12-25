<script lang="ts">
	import { m } from '#lib/text.ts';
	import { page } from '$app/state';
	import type { listView } from '#lib/server/project-views.ts';
	import { goto } from '$app/navigation';
	import AssigneeFilter from '#lib/components/AssigneeFilter.svelte';
	import EpicFilter from '#lib/components/EpicFilter.svelte';
	import FilterBar from '#lib/components/FilterBar.svelte';
	import ItemRow from '#lib/components/ItemRow.svelte';
	import BranchSwitcher from '#lib/components/BranchSwitcher.svelte';
	import type { Mark } from '#lib/core/branch-view.ts';
	import type { Switcher } from '#lib/server/branch-view.ts';
	import FirstItem from './FirstItem.svelte';
	import { shownUrl } from '#lib/address.ts';
	import { assigneeFilter, assigneeMatches } from '#lib/core/assignee.ts';
	import { dragHandlers, type MoveState } from '#lib/move.ts';
	import { STATUS_ORDER } from '#lib/format.ts';

	// The demo has no branches: it passes no switcher.
	let {
		data
	}: {
		data: ReturnType<typeof listView> & { switcher?: Switcher; marks?: Record<string, Mark> };
	} = $props();
	// Another branch's files are only looked at (PM37).
	const on = $derived(data.switcher?.current ?? null);
	const canEdit = $derived(page.data.project.canEdit && !on);
	// A Backlog.md folder takes new tasks, though nothing else here (PM42).
	const canAdd = $derived(canEdit || (page.data.project.canAddTasks && !on));
	const base = $derived(page.data.project.base as string);
	// Filters live in the page and are mirrored in the URL, so a filtered list can be shared.
	let status = $state(page.url.searchParams.get('status') ?? '');
	let job = $state(page.url.searchParams.get('job') ?? '');
	let assignee = $state(page.url.searchParams.get('for') ?? '');
	let epic = $state(page.url.searchParams.get('epic') ?? '');
	let type = $state(page.url.searchParams.get('type') ?? '');
	// Done items are hidden unless asked for (PM26), by the toggle or by choosing the done status.
	let showDone = $state(page.url.searchParams.get('done') === '1');
	const forPath = $derived(assigneeFilter(assignee, page.data.user?.login ?? null));
	const h = $derived(data.health);
	// Nothing to filter, drag or be above: say what to do first instead (PM79).
	const empty = $derived(!on && !page.data.project.counts.items);
	const notices = $derived(
		h.warnings.length +
			h.disagreements.length +
			h.dangling.length +
			h.unknownTasks.length +
			h.configWarnings.length +
			h.assignees.length +
			h.changes.length +
			h.epics.length
	);

	function filter(key: 'status' | 'job' | 'for' | 'epic' | 'type', value: string) {
		if (key === 'status') status = value;
		else if (key === 'job') job = value;
		else if (key === 'epic') epic = value;
		else if (key === 'type') type = value;
		else assignee = value;
		const u = shownUrl(page);
		if (value) u.searchParams.set(key, value);
		else u.searchParams.delete(key);
		goto(u.href, { replace: true, shallow: true });
	}
	function toggleDone(on: boolean) {
		showDone = on;
		const u = shownUrl(page);
		if (on) u.searchParams.set('done', '1');
		else u.searchParams.delete('done');
		goto(u.href, { replace: true, shallow: true });
	}
	const hidingDone = $derived(!showDone && !status);
	const shown = (it: {
		status: string;
		job: string | null;
		assignee: string | null;
		epic: string | null;
		type: string | null;
	}) =>
		(status ? it.status === status : showDone || it.status !== 'done') &&
		(!job || it.job === job) &&
		(!epic || it.epic === epic) &&
		(!type || it.type === type) &&
		(!forPath || assigneeMatches(it.assignee, forPath));
	const filtered = $derived(!!status || !!job || !!epic || !!type || !!forPath);
	const moves = $state<MoveState>({ busy: null, message: null });
	// Reordering needs the whole list in view: not while filtered.
	const canDrag = $derived(canEdit && !filtered && !empty);
	// A dropped item shows in its new place while the move is saved, then the real data replaces it.
	let moving = $state<{ id: string; to: string } | null>(null);
	type Entry = (typeof data.top)[number];
	const arranged = $derived.by(() => {
		const same = { top: data.top, sections: data.sections };
		if (!moving) return same;
		const lists: Entry[][] = [data.top, ...data.sections.map((s) => s.entries)];
		let item: Entry | undefined;
		const rest = lists.map((l) =>
			l.filter((e) => {
				if (e.kind === 'item' && e.item.id === moving!.id) item = e;
				return !(e.kind === 'item' && e.item.id === moving!.id);
			})
		);
		if (!item) return same;
		const [where, arg] = moving.to.split(':');
		let placed = false;
		const out = rest.map((l, n) => {
			if (where === 'before' || where === 'after') {
				const i = l.findIndex((e) => e.kind === 'item' && e.item.id === arg);
				if (i < 0) return l;
				placed = true;
				const at = where === 'before' ? i : i + 1;
				return [...l.slice(0, at), item!, ...l.slice(at)];
			}
			if (n - 1 !== Number(arg)) return l;
			placed = true;
			return where === 'start' ? [item!, ...l] : [...l, item!];
		});
		if (!placed) return same;
		return {
			top: out[0],
			sections: data.sections.map((s, i) => ({ ...s, entries: out[i + 1] }))
		};
	});
	const drag = dragHandlers(
		page.params.repo!,
		moves,
		() => canDrag,
		undefined,
		() => true,
		{
			set: (id, to) => (moving = { id, to }),
			clear: () => (moving = null)
		}
	);
</script>

<svelte:head><title>{m.ui_project_title({ project: page.data.project.name })}</title></svelte:head>

{#if data.switcher}<BranchSwitcher switcher={data.switcher} />{/if}

{#if page.data.project.readOnly}<p class="muted small">{m.ui_list_task_folder()}</p>{/if}
{#if page.data.project.taskFolderIgnored}<p class="muted small">
		{m.ui_list_task_folder_unused()}
	</p>{/if}

{#if !page.data.project.hasBacklog && !on}
	<p class="muted">
		{m.ui_list_this_repository_has_no_backlog()}
	</p>
{:else}
	{#if empty}
		{#if page.data.project.readOnly}
			<p class="muted">{m.ui_list_task_folder_empty()}</p>
		{:else}
			<FirstItem notes={h.notes.length} />
		{/if}
	{:else}
		<div class="tools">
			<p class="muted small">{m.ui_list_in_the_files_order_which()}</p>
			<FilterBar
				active={[status, job, epic, type, assignee].filter(Boolean).length + (showDone ? 1 : 0)}
			>
				<label
					>{m.ui_list_status()}
					<select value={status} onchange={(e) => filter('status', e.currentTarget.value)}>
						<option value="">{m.ui_board_all()}</option>
						{#each STATUS_ORDER as s (s)}<option value={s}>{s}</option>{/each}
					</select>
				</label>
				<label
					>{m.ui_list_area()}
					<select value={job} onchange={(e) => filter('job', e.currentTarget.value)}>
						<option value="">{m.ui_board_all()}</option>
						{#each data.jobs as j (j)}<option value={j}>{j}</option>{/each}
					</select>
				</label>
				<label
					><input
						type="checkbox"
						checked={showDone}
						disabled={!!status}
						onchange={(e) => toggleDone(e.currentTarget.checked)}
					/>
					{m.ui_list_show_done()}
					{#if data.doneCount}<span class="muted">({data.doneCount})</span>{/if}
				</label>
				{#if data.types.length}
					<label
						>{m.ui_board_type()}
						<select value={type} onchange={(e) => filter('type', e.currentTarget.value)}>
							<option value="">{m.ui_board_all()}</option>
							{#each data.types as t (t)}<option value={t}>{t}</option>{/each}
						</select>
					</label>
				{/if}
				<EpicFilter value={epic} epics={data.epics} onchange={(v) => filter('epic', v)} />
				<AssigneeFilter
					value={assignee}
					assignees={data.assignees}
					signedIn={!!page.data.user}
					onchange={(v) => filter('for', v)}
				/>
			</FilterBar>
			{#if canAdd}
				<a class="button" href="{base}/new"
					><span class="wide">{m.ui_list_add()} </span><span class="narrow"
						>+
					</span>{m.ui_list_item()}</a
				>
			{/if}
			{#if canEdit}
				<a class="button" href="{base}/new?bug=1"
					><span class="wide">{m.ui_list_add()} </span><span class="narrow"
						>+
					</span>{m.ui_list_bug()}</a
				>
			{/if}
		</div>
	{/if}

	{#if notices}
		<details class="health" id="health">
			<summary>{m.ui_list_health({ count: notices })}</summary>
			<ul>
				{#each h.disagreements as d, i (i)}<li>
						<strong>{m.ui_list_disagreement()}</strong>
						{d}
					</li>{/each}
				{#each h.warnings as w, i (i)}<li>
						{#if w.line}<strong>{m.ui_list_backlog_line({ line: w.line })}</strong>{/if}
						{w.message}
					</li>{/each}
				{#each h.dangling as d, i (i)}<li>
						<strong>{m.ui_list_dangling_reference()}</strong>
						{d}
					</li>{/each}
				{#each h.unknownTasks as t, i (i)}<li>
						<strong>{m.ui_list_plan_task({ task: t })}</strong>
						{m.ui_list_unknown_status()}
					</li>{/each}
				{#each h.configWarnings as c, i (i)}<li>
						<strong>{m.ui_list_projectmagic_yml()}</strong>
						{c}
					</li>{/each}
				{#each h.assignees as a, i (i)}<li><strong>{m.ui_list_for()}</strong> {a}</li>{/each}
				{#each h.changes as c, i (i)}<li><strong>{m.ui_list_change()}</strong> {c}</li>{/each}
				{#each h.epics as x, i (i)}<li><strong>{m.ui_list_epic()}</strong> {x}</li>{/each}
			</ul>
			{#if h.notes.length}<p class="muted small">
					{m.ui_list_notes({ notes: h.notes.join(' · ') })}
				</p>{/if}
		</details>
	{/if}

	{#if data.preambleHtml && !filtered}
		<details class="preamble">
			<summary>{m.ui_list_preamble()}</summary>
			<div class="prose">{@html data.preambleHtml}</div>
		</details>
	{/if}

	{#snippet entries(list: typeof data.top)}
		{#each list as e (e.start)}
			{#if e.kind === 'item'}
				{#if shown(e.item)}
					<div
						data-id={e.item.id}
						draggable={canDrag}
						class="drag"
						class:busy={moves.busy === e.item.id}
					>
						<ItemRow item={e.item} {base} branch={on?.name} mark={data.marks?.[e.item.id]} />
					</div>
				{/if}
			{:else if !filtered}
				<details class="note">
					<summary>{e.title}</summary>
					<div class="prose">{@html e.html}</div>
				</details>
			{/if}
		{/each}
	{/snippet}

	{#if moves.message}<p class="move-error" role="alert">{moves.message}</p>{/if}
	{#if canDrag}<p class="muted small hint">
			{m.ui_list_drag_a_row_onto_another()}
		</p>{/if}
	<div
		role="list"
		ondragstart={drag.ondragstart}
		ondragover={drag.ondragover}
		ondragend={drag.ondragend}
		ondrop={(e) => drag.ondrop(e)}
	>
		{@render entries(arranged.top)}
		{#each arranged.sections as sec, i (i)}
			{#if (empty && sec.entries.length) || (!empty && !filtered && !hidingDone) || sec.entries.some((e) => e.kind === 'item' && shown(e.item))}
				<section>
					<h2>{sec.title}</h2>
					{#if sec.introHtml}<div class="intro">{@html sec.introHtml}</div>{/if}
					{@render entries(sec.entries)}
					{#if canDrag}<div class="zone" data-to="end:{i}">
							{m.ui_list_drop_last({ section: sec.title })}
						</div>{/if}
				</section>
			{/if}
		{/each}
	</div>
{/if}

<style>
	.tools {
		display: flex;
		align-items: center;
		gap: 1rem;
		margin-bottom: 1rem;
		flex-wrap: wrap;
	}
	.tools p {
		margin: 0 auto 0 0;
		flex-basis: 100%;
	}
	@media (min-width: 761px) {
		.tools p {
			flex-basis: auto;
		}
	}
	@media (max-width: 760px) {
		.tools {
			gap: 0.5rem;
			margin-bottom: 0.5rem;
		}
		.tools p,
		.hint {
			display: none;
		}
		.tools .button {
			padding-inline: 0.5rem;
		}
		.wide {
			display: none;
		}
	}
	@media (min-width: 761px) {
		.narrow {
			display: none;
		}
	}
	label {
		font-size: 13px;
		color: var(--text-2);
		display: flex;
		gap: 0.4rem;
		align-items: center;
	}
	.small {
		font-size: 12.5px;
	}
	.health {
		background: var(--warn-bg);
		border-radius: var(--radius);
		padding: 0.6rem 0.9rem;
		margin-bottom: 1rem;
		font-size: 13.5px;
	}
	.health summary {
		cursor: pointer;
		color: var(--warn);
		font-weight: 500;
	}
	.health ul {
		margin: 0.5rem 0 0;
		padding-left: 1.2rem;
	}
	.note {
		background: var(--surface-1);
		border-radius: var(--radius);
		padding: 0.6rem 0.9rem;
		margin: 0.5rem 0 0.25rem;
	}
	/* The preamble is only a fold-out line above the list, so it takes no room of its own. */
	.preamble {
		margin: 0;
		padding: 0.1rem 0;
	}
	.preamble summary,
	.note summary {
		cursor: pointer;
		font: italic 16px var(--serif);
		color: var(--text-2);
	}
	.preamble .prose,
	.note .prose {
		margin-top: 0.75rem;
		font-size: 15px;
	}
	section {
		margin-top: 0.6rem;
	}
	.drag[draggable='true'] {
		cursor: grab;
	}
	.drag.busy {
		opacity: 0.4;
	}
	:global(.drop-target) {
		box-shadow: inset 0 3px 0 var(--accent);
	}
	.zone {
		font-size: 12px;
		color: var(--text-3);
		padding: 0.4rem 0.25rem;
		border: 1px dashed transparent;
		border-radius: var(--radius);
	}
	.zone:global(.drop-target) {
		border-color: var(--accent);
		box-shadow: none;
	}
	.hint {
		margin: 0 0 0.5rem;
	}
	.move-error {
		color: var(--danger);
	}
	h2 {
		font-size: 20px;
		line-height: 1.25;
		margin: 0;
		padding-bottom: 0.1rem;
	}
	.intro {
		font: italic 15px var(--serif);
		color: var(--text-2);
		margin: 0.2rem 0 0.5rem;
	}
	.intro :global(p) {
		margin: 0.2rem 0;
	}
</style>
