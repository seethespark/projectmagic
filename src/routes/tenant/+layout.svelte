<script lang="ts">
	import { m } from '#lib/text.ts';
	import Tabs from '#lib/components/Tabs.svelte';

	let { children, data } = $props();
</script>

<div class="admin">
	<h1>{m.ui_team_team()}</h1>
	<Tabs
		label={m.ui_team_team()}
		items={[
			{ href: '/tenant', label: m.team_tab_overview() },
			{ href: '/tenant/members', label: m.team_tab_members() },
			{ href: '/tenant/access', label: m.team_tab_access() },
			{ href: '/tenant/installations', label: m.team_tab_installations() },
			{ href: '/tenant/billing', label: m.team_tab_billing() },
			{ href: '/tenant/settings', label: m.team_tab_settings() },
			{ href: '/tenant/audit', label: m.team_tab_audit() },
			{ href: '/tenant/delete', label: m.team_tab_delete() }
		]}
	/>
	{#each data.planNotices as n (n)}<p class="flash warn" role="status">{n}</p>{/each}
	{@render children()}
</div>
