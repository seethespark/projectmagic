<script lang="ts">
	import { m } from '#lib/text.ts';
	import { page } from '$app/state';
	import { ago } from '#lib/format.ts';

	let { data } = $props();
	const repo = $derived(page.params.repo!);
	// Names from the files and GitHub: the same in every language.
	const MAIN = 'main';
</script>

<svelte:head
	><title>{m.project_branches_title({ project: page.data.project.name })}</title></svelte:head
>

<p class="muted small">
	{m.ui_project_every_branch_on_github_active()}
</p>

<table>
	<thead
		><tr
			><th>{m.ui_project_branch()}</th><th>{m.ui_project_linked_to()}</th><th
				>{m.ui_project_ahead_behind()}</th
			><th>{m.ui_project_pull_request()}</th><th>{m.ui_project_last_commit()}</th></tr
		></thead
	>
	<tbody>
		{#each data.branches as b (b.name)}
			<tr class:stale={!b.active} class:unlinked={b.unlinked}>
				<td>
					<a href="{data.repoUrl}/tree/{b.name}"><code>{b.name}</code></a>
					{#if b.isMain}<span class="tag">{MAIN}</span>{/if}
					{#if b.isEdits}<span class="tag">{m.ui_project_project_magic_edits()}</span>{/if}
					{#if b.isDeploy}<span class="tag">{m.ui_project_deploys()}</span>{/if}
					{#if !b.active}<span class="tag">{m.ui_project_stale()}</span>{/if}
				</td>
				<td>
					{#if b.items.length}
						{#each b.items as it, i (i)}{i ? ', ' : ''}<a
								href="/p/{repo}/i/{encodeURIComponent(it.id)}"><code>{it.id}</code> {it.title}</a
							>{/each}
					{:else if b.tasks.length}
						{m.project_plan_tasks({ tasks: b.tasks.join(', ') })}
					{:else if b.inferred}
						<a class="inferred" href="/p/{repo}/i/{encodeURIComponent(b.inferred)}"
							><code>{b.inferred}</code></a
						>
						<span class="muted">{m.ui_project_inferred()}</span>
					{:else if b.unlinked}
						<span class="warn">{m.ui_project_not_in_the_backlog()}</span>
					{/if}
				</td>
				<td class="mono">{b.isMain ? '' : `${b.ahead} · ${b.behind}`}</td>
				<td>
					{#each b.prs.slice(0, 2) as p (p.number)}<div>
							<a href={p.url}>#{p.number}</a>
							<span class="muted">{p.state.toLowerCase()}{p.draft ? m.project_draft() : ''}</span>
						</div>{/each}
				</td>
				<td><span class="muted">{ago(b.committedAt)}</span> <span class="msg">{b.message}</span></td
				>
			</tr>
		{/each}
	</tbody>
</table>

<style>
	.small {
		font-size: 12.5px;
		margin-top: 0;
	}
	table {
		width: 100%;
		border-collapse: collapse;
		font-size: 13px;
	}
	th {
		text-align: left;
		font-weight: 500;
		color: var(--text-3);
		padding: 0.4rem 0.5rem;
		border-bottom: 1px solid var(--line-strong);
	}
	td {
		padding: 0.55rem 0.5rem;
		border-bottom: 1px solid var(--line);
		vertical-align: top;
	}
	td a {
		text-decoration: none;
	}
	td:first-child code {
		white-space: nowrap;
	}
	tr.stale {
		opacity: 0.6;
	}
	tr.unlinked td:first-child {
		box-shadow: inset 3px 0 var(--warn);
	}
	.tag {
		font: 600 10px/15px var(--sans);
		border: 1px solid var(--line-strong);
		border-radius: 4px;
		padding: 0 0.3rem;
		margin-left: 0.3rem;
		color: var(--text-2);
	}
	.warn {
		color: var(--warn);
	}
	.inferred {
		border-bottom: 1px dashed var(--text-3);
	}
	.mono {
		font-family: var(--mono);
		white-space: nowrap;
	}
	.msg {
		display: block;
		color: var(--text-2);
	}
</style>
