<script lang="ts">
	import { m } from '#lib/text.ts';
	import { ago } from '#lib/format.ts';

	let { data } = $props();
</script>

<svelte:head><title>{m.ui_admin_tenants_admin_project_magic()}</title></svelte:head>

<form method="GET" role="search" class="form">
	<input
		type="search"
		name="q"
		value={data.q}
		placeholder={m.ui_admin_search_by_name_or_address()}
		aria-label={m.ui_admin_search_tenants()}
	/>
</form>

{#if data.tenants.length}
	<table class="data">
		<thead>
			<tr
				><th>{m.ui_admin_tenant()}</th><th>{m.ui_list_status()}</th><th>{m.ui_admin_members()}</th
				><th>{m.ui_admin_accounts()}</th><th>{m.ui_team_projects_2()}</th><th
					>{m.ui_admin_created()}</th
				></tr
			>
		</thead>
		<tbody>
			{#each data.tenants as t (t.id)}
				<tr>
					<td
						><a href="/admin/tenants/{t.id}"><b>{t.name}</b></a>
						<code class="muted">{t.slug}</code></td
					>
					<td><span class="pill {t.status}">{t.status}</span></td>
					<td>{t.members}</td>
					<td>{t.installations}</td>
					<td>{t.projects}</td>
					<td class="muted">{ago(t.createdAt, Date.now())}</td>
				</tr>
			{/each}
		</tbody>
	</table>
{:else}
	<p class="muted">{data.q ? m.ui_admin_no_tenants_match() : m.ui_admin_no_tenants_yet()}</p>
{/if}
