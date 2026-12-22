<script lang="ts">
	import { m } from '#lib/text.ts';
	let { data } = $props();
	const c = $derived(data.counts);
</script>

<svelte:head><title>{m.ui_admin_admin_project_magic()}</title></svelte:head>

{#if data.attention.total}
	<a class="attention" class:critical={data.attention.critical > 0} href="/admin/ops">
		<b
			>{data.attention.critical
				? m.ui_admin_attention_critical({
						count: data.attention.total,
						critical: data.attention.critical
					})
				: m.ui_admin_attention({ count: data.attention.total })}</b
		>
		<span>{data.attention.top.join(' · ')}{data.attention.total > 3 ? ' · …' : ''}</span>
	</a>
{:else}
	<a class="attention well" href="/admin/ops"
		><b>{m.ui_admin_all_is_well()}</b> <span>{m.ui_admin_operations()}</span></a
	>
{/if}
<div class="stats">
	<div class="stat"><b>{c.active}</b><span class="muted">{m.ui_admin_active_tenants()}</span></div>
	<div class="stat">
		<b>{c.pending}</b><span class="muted">{m.ui_admin_waiting_for_approval()}</span>
		{#if c.pending}<a href="/admin/tenants">{m.ui_admin_review()}</a>{/if}
	</div>
	<div class="stat"><b>{c.suspended}</b><span class="muted">{m.ui_admin_suspended()}</span></div>
	<div class="stat"><b>{c.week}</b><span class="muted">{m.ui_admin_created_this_week()}</span></div>
	<div class="stat">
		<b>{c.unclaimed}</b><span class="muted">{m.ui_admin_unclaimed_installations()}</span>
		{#if c.stale}<span class="pill unclaimed">{m.ui_admin_over_a_week({ count: c.stale })}</span
			>{/if}
	</div>
</div>

<p class="muted small">
	{m.ui_admin_platform_admins_see_tenants_metadata()}
</p>

<style>
	.attention {
		display: flex;
		flex-direction: column;
		gap: 0.2rem;
		padding: 0.7rem 1rem;
		border-radius: 10px;
		text-decoration: none;
		color: var(--warn);
		background: var(--warn-bg);
		border: 1px solid var(--line);
	}
	.attention.critical {
		color: var(--danger);
		background: var(--del-bg);
	}
	.attention.well {
		flex-direction: row;
		gap: 0.5rem;
		color: var(--st-done);
		background: var(--st-done-bg);
	}
	.attention span {
		color: var(--text-2);
		font-size: 13px;
	}
</style>
