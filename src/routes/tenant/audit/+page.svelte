<script lang="ts">
	import { m } from '#lib/text.ts';
	import { ago } from '#lib/format.ts';
	import { auditAction } from '#lib/audit-words.ts';

	let { data } = $props();

	// Targets in words where they can be looked up inside this team (PM81); anything else, and an
	// emailed invitation's address, is left blank.
	const target = (t: string | null) =>
		!t ? '' : t.startsWith('tenant:') ? m.audit_target_the_team() : (data.targets[t] ?? '');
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
				></tr
			></thead
		>
		<tbody>
			{#each data.rows as a (a.id)}
				{@const words = auditAction(a.action, a.data)}
				<tr class:support={a.action.startsWith('support.')}>
					<td class="muted" title={a.at}>{ago(a.at, Date.now())}</td>
					<td>{a.actor ?? m.words_the_service()}</td>
					<td
						>{#if words === a.action}<code>{a.action}</code>{:else}{words}{/if}</td
					>
					<td class="muted">{target(a.target)}</td>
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
