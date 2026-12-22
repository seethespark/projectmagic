<script lang="ts">
	import { m } from '#lib/text.ts';
	import { page } from '$app/state';
	import Tabs from '#lib/components/Tabs.svelte';

	let { children } = $props();
	// What a fix on the Operations tab came back with (PM51).
	const done = $derived(page.url.searchParams.get('done'));
	const failed = $derived(page.url.searchParams.get('failed'));
</script>

<div class="admin">
	<h1>{m.ui_shell_admin()}</h1>
	<Tabs
		label={m.ui_shell_admin()}
		items={[
			{ href: '/admin', label: m.ui_shell_overview() },
			{ href: '/admin/ops', label: m.ui_admin_operations() },
			{ href: '/admin/tenants', label: m.ui_admin_tenants() },
			{ href: '/admin/tiers', label: m.ui_admin_tab_tiers() },
			{ href: '/admin/users', label: m.ui_admin_tab_users() },
			{ href: '/admin/installations', label: m.ui_admin_tab_installations() },
			{ href: '/admin/settings', label: m.ui_shell_settings() },
			{ href: '/admin/support', label: m.ui_admin_tab_support() },
			{ href: '/admin/feedback', label: m.ui_fb_feedback() },
			{ href: '/admin/agents', label: m.ui_admin_tab_agents() },
			{ href: '/admin/audit', label: m.ui_admin_tab_audit() }
		]}
	/>
	{#if done}<p class="flash" role="status">{done}</p>{/if}
	{#if failed}<p class="flash error" role="alert">{failed}</p>{/if}
	{@render children()}
</div>
