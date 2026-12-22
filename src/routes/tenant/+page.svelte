<script lang="ts">
	import Words from '#lib/components/Words.svelte';
	import { m } from '#lib/text.ts';
	import { ago } from '#lib/format.ts';
	import { auditAction } from '#lib/audit-words.ts';

	let { data } = $props();
</script>

<svelte:head><title>{m.ui_team_team_project_magic()}</title></svelte:head>

<h2>{data.tenant.name} <code class="muted">{data.tenant.slug}</code></h2>

<div class="stats">
	<div class="stat">
		<b>{data.usage.members}</b><span class="muted">{m.ui_team_members()}</span>
	</div>
	<div class="stat">
		<b>{data.usage.projects}</b><span class="muted">{m.ui_team_projects()}</span>
	</div>
	<div class="stat">
		<b>{data.usage.installations}</b><span class="muted">{m.ui_team_github_accounts()}</span>
	</div>
	<div class="stat">
		<b>{data.usage.tokens.toLocaleString()}</b><span class="muted"
			>{m.ui_team_ai_tokens_today()}</span
		>
	</div>
</div>

{#if !data.usage.installations}
	<p class="panel">
		{#snippet link()}<a class="button primary" href="/tenant/installations"
				>{m.ui_team_connect_github()}</a
			>{/snippet}
		<Words message={m.team_no_github_yet} parts={{ link }} />
	</p>
{/if}

<section class="health" id="health">
	<h2>{m.ui_team_health()}</h2>
	{#if data.problems.length}
		<ul>
			{#each data.problems as x (x.key)}
				<li>
					<b
						>{#if x.href}<a href={x.href}>{x.title}</a>{:else}{x.title}{/if}</b
					>
					{#if x.detail}<code class="detail">{x.detail}</code>{/if}
					<span class="muted">{x.remedy}</span>
				</li>
			{/each}
		</ul>
	{:else}
		<p class="well" role="status">{m.ui_team_all_is_well_every_project()}</p>
	{/if}
</section>

<section>
	<h2>{m.ui_team_recent_admin_actions()}</h2>
	{#if data.recent.length}
		<table class="data">
			<tbody>
				{#each data.recent as a (a.at + a.action)}
					{@const words = auditAction(a.action)}
					<tr>
						<td
							>{#if words === a.action}<code>{a.action}</code>{:else}{words}{/if}</td
						>
						<td>{a.actor ?? m.words_the_service()}</td>
						<td class="muted">{ago(a.at, Date.now())}</td>
					</tr>
				{/each}
			</tbody>
		</table>
	{:else}
		<p class="muted">{m.ui_team_nothing_yet()}</p>
	{/if}
</section>

<style>
	.health ul {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}
	.health li {
		display: flex;
		flex-direction: column;
		gap: 0.2rem;
		background: var(--card);
		border: 1px solid var(--line);
		border-left: 4px solid var(--warn);
		border-radius: var(--radius);
		padding: 0.6rem 0.9rem;
		overflow-wrap: anywhere;
	}
	.detail {
		font-size: 12px;
	}
	.well {
		margin: 0;
		padding: 0.6rem 0.9rem;
		border-radius: var(--radius);
		background: var(--st-done-bg);
		color: var(--st-done);
	}
</style>
