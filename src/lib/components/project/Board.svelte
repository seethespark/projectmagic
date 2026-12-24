<script lang="ts">
	import { m } from '#lib/text.ts';
	import { page } from '$app/state';
	import type { boardView } from '#lib/server/project-views.ts';
	import { goto } from '$app/navigation';
	import AssigneeFilter from '#lib/components/AssigneeFilter.svelte';
	import EpicFilter from '#lib/components/EpicFilter.svelte';
	import FilterBar from '#lib/components/FilterBar.svelte';
	import { shownUrl } from '#lib/address.ts';
	import { assigneeFilter, assigneeMatches } from '#lib/core/assignee.ts';
	import { BACKLOG_SOURCE } from '#lib/core/status.ts';
	import StatusPill from '#lib/components/StatusPill.svelte';
	import FirstItem from './FirstItem.svelte';
	import BranchSwitcher from '#lib/components/BranchSwitcher.svelte';
	import { markLabel } from '#lib/branch-words.ts';
	import type { Mark } from '#lib/core/branch-view.ts';
	import type { Switcher } from '#lib/server/branch-view.ts';
	import { ago } from '#lib/format.ts';
	import { dragHandlers, setStatus, type MoveState } from '#lib/move.ts';

	// The demo has no branches: it passes no switcher.
	let {
		data
	}: {
		data: ReturnType<typeof boardView> & { switcher?: Switcher; marks?: Record<string, Mark> };
	} = $props();
	// Another branch's files are only looked at (PM37).
	const on = $derived(data.switcher?.current ?? null);
	// Backlog.md tasks move between columns, and aren't ordered here (PM42).
	const tasks = $derived(!!page.data.project.canChangeTasks);
	const canEdit = $derived((page.data.project.canEdit || tasks) && !on);
	const query = $derived(on ? `?branch=${encodeURIComponent(on.name)}` : '');
	const base = $derived(page.data.project.base as string);
	// The For filter (PM16), mirrored in the URL like the List's filters.
	let assignee = $state(page.url.searchParams.get('for') ?? '');
	const forPath = $derived(assigneeFilter(assignee, page.data.user?.login ?? null));
	// The Epic filter (PM1) works the same way.
	let epic = $state(page.url.searchParams.get('epic') ?? '');
	let type = $state(page.url.searchParams.get('type') ?? '');
	function setFilter(key: 'for' | 'epic' | 'type', value: string) {
		if (key === 'for') assignee = value;
		else if (key === 'type') type = value;
		else epic = value;
		const u = shownUrl(page);
		if (value) u.searchParams.set(key, value);
		else u.searchParams.delete(key);
		goto(u.href, { replace: true, shallow: true });
	}
	const filtered = $derived(!!forPath || !!epic || !!type);
	const lanes = $derived(
		data.lanes
			.map((l) => ({
				...l,
				cells: l.cells.map((c) =>
					c.filter(
						(it) =>
							(!forPath || assigneeMatches(it.assignee, forPath)) &&
							(!epic || it.epic === epic) &&
							(!type || it.type === type)
					)
				)
			}))
			.filter((l) => !filtered || l.cells.some((c) => c.length))
	);
	// No items: say what to do first, and keep the columns only for what has shipped (PM79).
	const empty = $derived(!on && page.data.project.hasBacklog && !page.data.project.counts.items);
	const moves = $state<MoveState>({ busy: null, message: null });
	// Dropping a card into another column sets its status (PM27). In progress and in review come
	// from branches and pull requests, so they can't be set. Blocked and built ask what they wait on.
	let ask = $state<{ id: string; status: string; waiting: string } | null>(null);
	let finish = $state<string | null>(null);
	async function intoColumn(id: string, _from: string, to: string) {
		if (tasks) {
			if (to === 'done' && !page.data.project.canFinishTasks) {
				moves.message = `Setting ${to} is for people who can accept items. A team admin can let you.`;
				return;
			}
			if ((await setStatus(page.params.repo!, id, to, null, moves)) === 'open-criteria')
				finish = id;
			return;
		}
		if (to === 'in progress' || to === 'in review') {
			moves.message = `${to} comes from branches and pull requests, so a card can't be dropped there.`;
			return;
		}
		if ((to === 'built' || to === 'done') && !page.data.project.canAccept) {
			moves.message = `Setting ${to} is for people who can accept items. A team admin can let you.`;
			return;
		}
		const card = lanes.flatMap((l) => l.cells.flat()).find((c) => c.id === id);
		if ((to === 'blocked' || to === 'built') && !card?.waitingHtml)
			ask = { id, status: to, waiting: '' };
		else setStatus(page.params.repo!, id, to, null, moves);
	}
	async function confirmAsk() {
		if (!ask?.waiting.trim()) return;
		const { id, status, waiting } = ask;
		ask = null;
		await setStatus(page.params.repo!, id, status, waiting, moves);
	}
	const drag = dragHandlers(
		page.params.repo!,
		moves,
		() => canEdit,
		intoColumn,
		() => !forPath && !tasks
	);
	const totals = $derived(
		data.columns.map((_, i) => lanes.reduce((n, l) => n + l.cells[i].length, 0))
	);
</script>

<svelte:head
	><title>{m.ui_project_title_board({ project: page.data.project.name })}</title></svelte:head
>

{#if data.switcher}<BranchSwitcher switcher={data.switcher} />{/if}

{#if empty}
	{#if page.data.project.readOnly}
		<p class="muted">{m.ui_list_task_folder_empty()}</p>
	{:else}
		<FirstItem />
	{/if}
{:else}
	<div class="tools">
		<p class="muted small">
			{m.ui_board_columns_come_from_the_files()}
		</p>
		<FilterBar active={[type, epic, assignee].filter(Boolean).length}>
			{#if data.types.length}
				<label
					>{m.ui_board_type()}
					<select value={type} onchange={(e) => setFilter('type', e.currentTarget.value)}>
						<option value="">{m.ui_board_all()}</option>
						{#each data.types as t (t)}<option value={t}>{t}</option>{/each}
					</select>
				</label>
			{/if}
			<EpicFilter value={epic} epics={data.epics} onchange={(v) => setFilter('epic', v)} />
			<AssigneeFilter
				value={assignee}
				assignees={data.assignees}
				signedIn={!!page.data.user}
				onchange={(v) => setFilter('for', v)}
			/>
		</FilterBar>
	</div>
{/if}

{#if ask}
	<form
		class="ask"
		onsubmit={(e) => {
			e.preventDefault();
			confirmAsk();
		}}
	>
		<label
			>{ask.status === 'blocked'
				? m.ui_board_blocked_on({ id: ask.id })
				: m.ui_board_waiting_on({ id: ask.id })}
			<input bind:value={ask.waiting} required />
		</label>
		<button type="submit">{m.ui_board_set_status({ status: ask.status })}</button>
		<button type="button" class="secondary" onclick={() => (ask = null)}
			>{m.ui_project_cancel()}</button
		>
	</form>
{/if}
{#if finish}
	<div class="ask">
		<span>{m.ui_task_finish_card({ id: finish })}</span>
		<button
			type="button"
			onclick={() => {
				const id = finish!;
				finish = null;
				setStatus(page.params.repo!, id, 'done', null, moves, true);
			}}>{m.ui_task_finish()}</button
		>
		<button type="button" class="secondary" onclick={() => (finish = null)}
			>{m.ui_project_cancel()}</button
		>
	</div>
{/if}
{#if moves.message}<p class="move-error" role="alert">{moves.message}</p>{/if}
{#if canEdit && !empty}<p class="muted small">
		{tasks
			? m.ui_task_board_drag()
			: page.data.project.canAccept
				? m.ui_board_drag_accept()
				: m.ui_board_drag()}
	</p>{/if}
{#if !empty || data.shipped.length}
	<div
		class="board"
		style="--cols: {data.columns.length}"
		role="list"
		ondragstart={drag.ondragstart}
		ondragover={drag.ondragover}
		ondragend={drag.ondragend}
		ondrop={(e) => drag.ondrop(e)}
	>
		<div class="colheads">
			{#each data.columns as c, i (c)}
				<div>
					<StatusPill status={c} />
					<span class="muted">{c === 'done' ? totals[i] + data.shipped.length : totals[i]}</span>
				</div>
			{/each}
		</div>
		{#each lanes as lane, ix (ix)}
			<details open class="lane">
				<summary
					>{lane.title}
					<span class="muted">{lane.cells.reduce((n, c) => n + c.length, 0)}</span></summary
				>
				<div class="cells">
					{#each lane.cells as cell, i (i)}
						<div
							class="cell"
							data-status={data.columns[i]}
							data-to={lane.section === null ? undefined : `end:${lane.section}`}
						>
							{#each cell as it, j (j)}
								<a
									class="card"
									class:busy={moves.busy === it.id}
									href="{base}/i/{encodeURIComponent(it.id)}{query}"
									data-id={it.id}
									draggable={canEdit && (!tasks || it.editable)}
								>
									<div class="top">
										<span class="id">{it.id}</span>{#if it.star}<span class="star">★</span>{/if}
										<span class="tags">
											{#if data.marks?.[it.id]}<span class="tag pending"
													>{markLabel(data.marks[it.id])}</span
												>{/if}
											{#if it.pending}<span class="tag pending">{m.ui_row_pending()}</span>{/if}
											{#if it.type === 'bug'}<span class="tag bug">{m.ui_row_bug()}</span>{/if}
											{#if it.job}<span class="tag">{it.job}</span>{/if}
											{#if it.assignee}<span class="tag mono" title={m.ui_filter_for()}
													>{it.assignee}</span
												>{/if}
											{#if it.epic}<span class="tag mono" title={m.ui_filter_epic()}>{it.epic}</span
												>{/if}
											{#if it.size}<span class="tag mono">{it.size}</span>{/if}
										</span>
									</div>
									<div class="title">{@html it.titleHtml}</div>
									{#each it.drift as d, ix (ix)}
										<div class="drift" title={d.text.replace(/`/g, '')}>{d.label}</div>
									{/each}
									{#if it.waitingHtml && (it.status === 'blocked' || it.status === 'built' || it.blocked)}
										<div class="waiting {it.status}">{@html it.waitingHtml}</div>
									{/if}
									{#if it.source !== BACKLOG_SOURCE}<div class="source">{it.source}</div>{/if}
								</a>
							{/each}
						</div>
					{/each}
				</div>
			</details>
		{/each}
		{#if data.shipped.length}
			<details open class="lane">
				<summary
					>{m.ui_board_shipped_30_days()} <span class="muted">{data.shipped.length}</span></summary
				>
				<div class="cells">
					{#each data.columns as c (c)}
						<div class="cell">
							{#if c === 'done'}
								{#each data.shipped as d, ix (ix)}
									<a class="card" href="{base}/done#{d.id}">
										<div class="top"><span class="id">{d.id}</span></div>
										<div class="title">{d.title}</div>
										<div class="source">{ago(d.at)}</div>
									</a>
								{/each}
							{/if}
						</div>
					{/each}
				</div>
			</details>
		{/if}
	</div>
{/if}

<style>
	.tools {
		display: flex;
		align-items: center;
		gap: 1rem;
		flex-wrap: wrap;
	}
	.tools p {
		margin: 0 auto 0 0;
		flex: 1 1 20rem;
	}
	.small {
		font-size: 12.5px;
		margin-top: 0;
	}
	.board {
		overflow-x: auto;
	}
	.colheads,
	.cells {
		display: grid;
		grid-template-columns: repeat(var(--cols), minmax(13rem, 1fr));
		gap: 0.6rem;
		min-width: calc(var(--cols) * 13.6rem);
	}
	.colheads {
		padding: 0.5rem 0;
		font-size: 13px;
	}
	.lane {
		margin: 0.5rem 0 1rem;
	}
	.lane summary {
		font: 20px var(--serif);
		cursor: pointer;
		padding: 0.3rem 0;
		border-top: 1px solid var(--line);
	}
	.lane summary .muted {
		font: 12px var(--sans);
	}
	.cell {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		min-height: 2rem;
		background: var(--surface-1);
		border-radius: var(--radius);
		padding: 0.4rem;
	}
	.card {
		background: var(--card);
		border: 1px solid var(--line);
		border-radius: var(--radius);
		padding: 0.55rem 0.6rem;
		text-decoration: none;
		display: flex;
		flex-direction: column;
		gap: 0.3rem;
	}
	.card:hover {
		border-color: var(--line-strong);
	}
	.card.busy {
		opacity: 0.4;
	}
	:global(.drop-target) {
		box-shadow: 0 -3px 0 var(--accent);
	}
	.cell:global(.drop-target) {
		box-shadow: inset 0 0 0 2px var(--accent);
	}
	.ask {
		display: flex;
		align-items: center;
		gap: 0.6rem;
		flex-wrap: wrap;
		margin: 0.5rem 0;
	}
	.ask input {
		min-width: 18rem;
	}
	.move-error {
		color: var(--danger);
	}
	.top {
		display: flex;
		align-items: flex-start;
		gap: 0.3rem;
		flex-wrap: wrap;
	}
	.id {
		font: 500 12px var(--mono);
	}
	.star {
		color: var(--warn);
	}
	.tags {
		margin-left: auto;
		display: flex;
		flex-wrap: wrap;
		justify-content: flex-end;
		gap: 0.25rem;
	}
	.tag {
		font: 600 10px/15px var(--sans);
		border: 1px solid var(--line-strong);
		border-radius: 4px;
		padding: 0 0.3rem;
		color: var(--text-2);
	}
	.tag.mono {
		font-family: var(--mono);
		font-weight: 500;
	}
	.tag.bug {
		border-color: var(--danger);
		color: var(--danger);
	}
	.drift {
		font: 600 11px/1.4 var(--sans);
		color: var(--warn);
	}
	.tag.pending {
		border-color: var(--accent);
		color: var(--accent);
	}
	.title {
		font: 15px/1.35 var(--serif);
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}
	.waiting {
		font-size: 12px;
		color: var(--warn);
	}
	.waiting.built {
		color: var(--st-built);
	}
	.source {
		font-size: 11.5px;
		color: var(--text-3);
	}
	@media (max-width: 760px) {
		.tools p {
			flex-basis: 100%; /* the introduction goes below, not beside, the tab picker (BUG10) */
		}
	}
</style>
