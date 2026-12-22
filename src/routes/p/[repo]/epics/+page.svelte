<script lang="ts">
	import { m } from '#lib/text.ts';
	import Words from '#lib/components/Words.svelte';
	import { page } from '$app/state';
	import StatusPill from '#lib/components/StatusPill.svelte';
	import { STATUS_ORDER } from '#lib/format.ts';

	let { data } = $props();
	const repo = $derived(page.params.repo!);
	const elsewhereKey = $derived(`Epic: ${repo}:EP3`);
	const done = (c: Partial<Record<string, number>>) => c.done ?? 0;
	// A new item for an epic, in this repository or another (PM36): there it names `<repo>:EP3`.
	const addHref = (to: { repo: string; here: boolean }, epic: string) =>
		`/p/${to.repo}/new?epic=${encodeURIComponent(to.here ? epic : `${repo}:${epic}`)}`;
	// Names from the files and GitHub: the same in every language.
	const EPIC_EP3 = 'Epic: EP3';
	const ITEM_HEADING = '### EP1 Title';
	const SECTION_HEADING = '## EP1 Title';
	const BACKLOG_FILE = 'backlog.md';
	const EPICS_FILE = 'epics.md';
	const TARGET_LINE = '**Target:**';
	const EPIC_EP1 = 'Epic: EP1';
</script>

{#snippet localEpic()}<code>{EPIC_EP3}</code>{/snippet}
{#snippet remoteEpic()}<code>{elsewhereKey}</code>{/snippet}
{#snippet itemHeading()}<code>{ITEM_HEADING}</code>{/snippet}
{#snippet sectionHeading()}<code>{SECTION_HEADING}</code>{/snippet}
{#snippet backlogName()}<code>{BACKLOG_FILE}</code>{/snippet}
{#snippet epicsName()}<code>{EPICS_FILE}</code>{/snippet}
{#snippet targetName()}<code>{TARGET_LINE}</code>{/snippet}
{#snippet joinName()}<code>{EPIC_EP1}</code>{/snippet}

<svelte:head
	><title>{m.project_epics_title({ project: page.data.project.name })}</title></svelte:head
>

<p class="muted small">
	<Words message={m.project_epics_intro} parts={{ local: localEpic, remote: remoteEpic }} />
</p>

{#each data.epics as e, ix (ix)}
	<section id={e.id}>
		<h2>
			{#if e.hasItem}<a href="/p/{repo}/i/{e.id}"><code>{e.id}</code></a>{:else}<code>{e.id}</code
				>{/if}
			{e.title ?? ''}
			{#if e.status}<StatusPill status={e.status} small />{/if}
			{#if !e.declared}<span class="muted small">{m.ui_project_not_declared()}</span>{/if}
		</h2>
		{#if e.repos > 1}<p class="muted small">{m.project_across({ count: e.repos })}</p>{/if}
		{#if e.target}<p class="muted small">{m.project_epic_target({ target: e.target })}</p>{/if}
		{#if e.descriptionHtml}<div class="desc">{@html e.descriptionHtml}</div>{/if}
		{#if e.total}
			<div
				class="bar"
				role="img"
				aria-label={m.project_of_done({ done: done(e.counts), total: e.total })}
				title={m.project_of_done({ done: done(e.counts), total: e.total })}
			>
				{#each STATUS_ORDER as st (st)}
					{#if e.counts[st]}<span class="seg {st.replace(' ', '-')}" style="flex: {e.counts[st]}"
						></span>{/if}
				{/each}
			</div>
			<p class="muted small">
				{m.project_of_done({ done: done(e.counts), total: e.total })} ·
				{#each STATUS_ORDER.filter((st) => e.counts[st] && st !== 'done') as st, i (st)}{i
						? ', '
						: ''}{e.counts[st]}
					{st}{/each}
				· <a href="/p/{repo}?epic={e.id}&done=1">{m.ui_project_list()}</a> ·
				<a href="/p/{repo}/board?epic={e.id}">{m.ui_project_board()}</a>
			</p>
			<ul>
				{#each e.items as i, n (n)}
					<li>
						<StatusPill status={i.status} small />
						<a href="/p/{repo}/i/{encodeURIComponent(i.id)}"><code>{i.id}</code></a>
						{@html i.titleHtml}
					</li>
				{/each}
				{#each e.shipped as d, ix (ix)}
					<li>
						<StatusPill status="done" small />
						<a href="/p/{repo}/done#{d.id}"><code>{d.id}</code></a>
						{d.title} <span class="muted small">{m.ui_project_shipped()}</span>
					</li>
				{/each}
				{#each e.elsewhere as other, ix (ix)}
					<li>
						<StatusPill status={other.status} small />
						<a href={other.href}><code>{other.repo}:{other.id}</code></a>
						{#if other.title}{other.title}{:else}<span class="muted small"
								>{m.ui_project_in_a_repository_you_cant()}</span
							>{/if}
						{#if other.shipped}<span class="muted small">{m.ui_project_shipped()}</span>{/if}
					</li>
				{/each}
			</ul>
		{:else}
			<p class="muted">{m.ui_project_no_items_name_this_epic()}</p>
		{/if}
		{#if e.declared && data.addTo.length}
			<p class="muted small add">
				{m.project_add_to({ id: e.id })}
				{#each data.addTo as to, i (to.repo)}{i ? ', ' : ''}<a href={addHref(to, e.id)}>{to.name}</a
					>{/each}.
			</p>
		{/if}
	</section>
{:else}
	<p class="muted">
		<Words
			message={m.project_no_epics}
			parts={{
				item: itemHeading,
				section: sectionHeading,
				backlog: backlogName,
				epics: epicsName,
				target: targetName,
				join: joinName
			}}
		/>
	</p>
{/each}

{#if data.elsewhereEpics.length}
	<section>
		<h2>{m.ui_project_in_other_repositories_epics()}</h2>
		<ul>
			{#each data.elsewhereEpics as x, ix (ix)}
				<li>
					<a href={x.href}><code>{x.epic}</code></a>
					{x.title ?? ''}
					<ul class="nested">
						{#each x.items as i, n (n)}
							<li>
								<StatusPill status={i.status} small />
								<a href="/p/{repo}/i/{encodeURIComponent(i.id)}"><code>{i.id}</code></a>
								{i.title}
							</li>
						{/each}
					</ul>
				</li>
			{/each}
		</ul>
	</section>
{/if}

<style>
	section {
		margin-bottom: 1.5rem;
	}
	h2 {
		font: 20px var(--serif);
		margin: 0 0 0.4rem;
	}
	.desc {
		margin: 0 0 0.6rem;
	}
	.desc :global(p) {
		margin: 0.2rem 0;
	}
	.small {
		font-size: 12.5px;
	}
	.bar {
		display: flex;
		height: 8px;
		border-radius: 4px;
		overflow: hidden;
		background: var(--line);
	}
	.seg {
		background: var(--st-todo);
	}
	.seg.in-progress {
		background: var(--st-progress);
	}
	.seg.in-review {
		background: var(--st-review);
	}
	.seg.blocked {
		background: var(--warn);
	}
	.seg.built {
		background: var(--st-built);
	}
	.seg.done {
		background: var(--st-done);
	}
	ul {
		list-style: none;
		padding: 0;
		margin: 0.4rem 0 0;
	}
	li {
		padding: 0.25rem 0;
		border-bottom: 1px solid var(--line);
	}
	.nested {
		margin: 0.2rem 0 0 1rem;
	}
	.nested li:last-child {
		border-bottom: 0;
	}
	.add {
		margin-top: 0.5rem;
	}
</style>
