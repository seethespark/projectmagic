<script lang="ts">
	import { ago } from '#lib/format.ts';
	import { m } from '#lib/text.ts';

	let { data } = $props();
</script>

<svelte:head><title>{m.ui_admin_audit_admin_project_magic()}</title></svelte:head>

<p class="muted">
	{m.ui_admin_audit_intro()} <a href="/admin/audit/changes">{m.audit_changes_link()}</a>
</p>

{#if data.rows.length}
	<table class="data">
		<thead
			><tr
				><th>{m.ui_team_when()}</th><th>{m.ui_team_who()}</th><th>{m.ui_admin_tenant()}</th><th
					>{m.ui_team_action()}</th
				><th>{m.ui_team_target()}</th></tr
			></thead
		>
		<tbody>
			{#each data.rows as a (a.id)}
				<tr>
					<td class="muted" title={a.at}>{ago(a.at, Date.now())}</td>
					<td>{a.actor ?? m.ui_admin_the_service()}</td>
					<td>{a.tenant ?? ''}</td>
					<td><code>{a.action}</code></td>
					<td class="muted">{a.target ?? ''}</td>
				</tr>
			{/each}
		</tbody>
	</table>
{:else}
	<p class="muted">{m.ui_team_nothing_yet()}</p>
{/if}
