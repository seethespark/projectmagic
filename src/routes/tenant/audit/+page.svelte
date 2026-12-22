<script lang="ts">
	import { m } from '#lib/text.ts';
	import { ago } from '#lib/format.ts';

	let { data } = $props();
	const detail = (d: unknown) => (d && typeof d === 'object' ? JSON.stringify(d) : '');
</script>

<svelte:head><title>{m.ui_team_audit_project_magic()}</title></svelte:head>

<p class="muted">
	{m.ui_team_what_this_teams_admins_did()}
</p>

{#if data.rows.length}
	<table class="data">
		<thead
			><tr
				><th>{m.ui_team_when()}</th><th>{m.ui_team_who()}</th><th>{m.ui_team_action()}</th><th
					>{m.ui_team_target()}</th
				><th>{m.ui_team_detail()}</th></tr
			></thead
		>
		<tbody>
			{#each data.rows as a (a.id)}
				<tr class:support={a.action.startsWith('support.')}>
					<td class="muted" title={a.at}>{ago(a.at, Date.now())}</td>
					<td>{a.actor ?? m.words_the_service()}</td>
					<td><code>{a.action}</code></td>
					<td class="muted">{a.target ?? ''}</td>
					<td class="muted small">{detail(a.data)}</td>
				</tr>
			{/each}
		</tbody>
	</table>
{:else}
	<p class="muted">{m.ui_team_nothing_yet()}</p>
{/if}

<style>
	.support {
		background: var(--warn-bg);
	}
</style>
