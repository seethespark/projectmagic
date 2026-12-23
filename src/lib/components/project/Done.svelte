<script lang="ts">
	import { m } from '#lib/text.ts';
	import { page } from '$app/state';
	import type { doneView } from '#lib/server/project-views.ts';
	import { ago } from '#lib/format.ts';

	let { data }: { data: ReturnType<typeof doneView> } = $props();
	const base = $derived(page.data.project.base as string);
	const pruned = $derived(data.done.filter((d) => !d.unpruned));
	const unpruned = $derived(data.done.filter((d) => d.unpruned));
</script>

<svelte:head
	><title>{m.ui_project_title_done({ project: page.data.project.name })}</title></svelte:head
>

{#if unpruned.length}
	<h2>{m.ui_done_done_still_in_the_backlog()}</h2>
	<p class="muted small">
		{m.ui_done_marked_done_in_their_meta()}
	</p>
	<ul>
		{#each unpruned as d, ix (ix)}
			<li id={d.id}>
				<a href="{base}/i/{encodeURIComponent(d.id)}"><code>{d.id}</code> {@html d.titleHtml}</a>
			</li>
		{/each}
	</ul>
{/if}

<h2>{m.ui_done_shipped()}</h2>
<p class="muted small">
	{m.ui_done_removed_from_mains_backlog_newest()}
</p>
{#if pruned.length}
	<ul>
		{#each pruned as d, ix (ix)}
			<li id={d.id}>
				<a href="{base}/i/{encodeURIComponent(d.id)}"><code>{d.id}</code> {@html d.titleHtml}</a>
				<span class="muted">
					{d.at
						? ago(d.at)
						: d.aboutAt
							? m.ui_done_about({ when: ago(d.aboutAt) })
							: m.ui_done_no_date()}{#if d.commit}
						· <a href="{data.repoUrl}/commit/{d.commit}"><code>{d.commit.slice(0, 7)}</code></a
						>{/if}{#if d.pr}
						· <a href="{data.repoUrl}/pull/{d.pr}">{m.ui_evidence_pr({ number: d.pr })}</a>{/if}
				</span>
			</li>
		{/each}
	</ul>
{:else}
	<p class="muted">{m.ui_done_nothing_has_shipped_yet()}</p>
{/if}

{#if data.deleted.length}
	<details class="deleted">
		<summary>{m.ui_done_deleted_count({ count: data.deleted.length })}</summary>
		<p class="muted small">
			{m.ui_done_deleted_with_project_magics_remove()}
		</p>
		<ul>
			{#each data.deleted as d (d.id)}
				<li id={d.id}>
					<a href="{base}/i/{encodeURIComponent(d.id)}"><code>{d.id}</code> {@html d.titleHtml}</a>
					<span class="muted"
						>{ago(d.at)}{#if d.by}
							· @{d.by}{/if}</span
					>
				</li>
			{/each}
		</ul>
	</details>
{/if}

<style>
	h2 {
		font-size: 24px;
		margin-top: 1.5rem;
	}
	.small {
		font-size: 12.5px;
		margin-top: 0.2rem;
	}
	ul {
		list-style: none;
		padding: 0;
	}
	li {
		display: flex;
		justify-content: space-between;
		gap: 1rem;
		padding: 0.5rem 0.25rem;
		border-bottom: 1px solid var(--line);
		flex-wrap: wrap;
	}
	li > a {
		text-decoration: none;
	}
	.muted {
		font-size: 12.5px;
	}
	.deleted {
		margin-top: 2rem;
	}
	.deleted summary {
		cursor: pointer;
		color: var(--text-3);
	}
</style>
