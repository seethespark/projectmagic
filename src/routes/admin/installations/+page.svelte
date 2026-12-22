<script lang="ts">
	import { m } from '#lib/text.ts';
	import { ago } from '#lib/format.ts';

	let { data, form } = $props();
</script>

<svelte:head><title>{m.ui_admin_installations_admin_project_magic()}</title></svelte:head>

{#if form?.done}<p class="flash" role="status">{form.done}</p>{/if}
{#if form?.reason}<p class="flash error" role="alert">{form.reason}</p>{/if}

<p class="muted">
	{m.ui_admin_installations_intro({ days: data.staleDays })}
</p>

{#if data.installations.length}
	<table class="data">
		<thead
			><tr
				><th>{m.ui_team_account()}</th><th>{m.ui_admin_tenant()}</th><th
					>{m.ui_team_projects_2()}</th
				><th>{m.ui_admin_installed()}</th><th></th></tr
			></thead
		>
		<tbody>
			{#each data.installations as i (i.id)}
				<tr>
					<td
						><b>{i.accountLogin}</b>
						<span class="muted small"
							>{i.accountType === 'User' ? m.ui_admin_personal() : m.ui_admin_organisation()}</span
						></td
					>
					<td>
						{#if i.tenantId}<a href="/admin/tenants/{i.tenantId}">{i.tenantName}</a>
						{:else}<span class="pill unclaimed">{m.ui_admin_unclaimed()}</span>{#if i.stale}
								<span class="pill suspended">{m.ui_item_stale()}</span>{/if}{/if}
					</td>
					<td>{i.projects}</td>
					<td class="muted">{ago(i.createdAt, Date.now())}</td>
					<td>
						{#if !i.tenantId}
							<form method="POST" action="?/uninstall">
								<input type="hidden" name="installation" value={i.id} />
								<button class="button danger">{m.ui_admin_uninstall()}</button>
							</form>
						{/if}
					</td>
				</tr>
			{/each}
		</tbody>
	</table>
{:else}
	<p class="muted">{m.ui_admin_no_installations()}</p>
{/if}
