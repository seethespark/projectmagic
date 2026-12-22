<script lang="ts">
	import { m, say } from '#lib/text.ts';
	import { ago } from '#lib/format.ts';

	let { data, form } = $props();
</script>

<svelte:head><title>{m.ui_admin_users_admin_project_magic()}</title></svelte:head>

{#if form?.done}<p class="flash" role="status">{form.done}</p>{/if}
{#if form?.problem}<p class="flash error" role="alert">{say(form.problem)}</p>
{:else if form?.reason}<p class="flash error" role="alert">{form.reason}</p>{/if}

<form method="GET" role="search" class="form">
	<input
		type="search"
		name="q"
		value={data.q}
		placeholder={m.ui_admin_search_by_github_login_or()}
		aria-label={m.ui_admin_search_users()}
	/>
</form>

<table class="data">
	<thead
		><tr
			><th>{m.ui_team_person()}</th><th>{m.ui_admin_tenants()}</th><th>{m.ui_admin_signed_up()}</th
			><th></th></tr
		></thead
	>
	<tbody>
		{#each data.users as u (u.id)}
			<tr>
				<td>
					<b>{u.login}</b>{#if u.name}<span class="muted small"> {u.name}</span>{/if}
					{#if u.platformRole === 'admin'}<span class="pill">{m.ui_admin_platform_admin()}</span
						>{/if}
					{#if u.disabled}<span class="pill suspended">{m.ui_admin_disabled()}</span>{/if}
				</td>
				<td>{u.tenants.map((t) => `${t.name} (${t.role})`).join(', ') || '—'}</td>
				<td class="muted">{ago(u.createdAt, Date.now())}</td>
				<td>
					{#if u.id !== data.me}
						<form method="POST">
							<input type="hidden" name="user" value={u.id} />
							<input type="hidden" name="disable" value={u.disabled ? '0' : '1'} />
							<button class="button {u.disabled ? '' : 'danger'}"
								>{u.disabled ? m.ui_admin_enable() : m.ui_admin_disable()}</button
							>
						</form>
					{/if}
				</td>
			</tr>
		{/each}
	</tbody>
</table>
