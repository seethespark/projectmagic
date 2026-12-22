<script lang="ts">
	import Words from '#lib/components/Words.svelte';
	import { m } from '#lib/text.ts';
	import ServiceSettings from '#lib/components/ServiceSettings.svelte';
	let { data, form } = $props();
	const WHAT: Record<string, () => string> = {
		open: m.ui_admin_signup_open,
		approval: m.ui_admin_signup_approval,
		closed: m.ui_admin_signup_closed
	};
</script>

<svelte:head><title>{m.ui_admin_settings_admin_project_magic()}</title></svelte:head>

<form method="POST" action="?/signup" class="panel form">
	<h2>{m.ui_admin_sign_up()}</h2>
	{#if form?.done}<p class="flash" role="status">{form.done}</p>{/if}
	{#if form?.reason}<p class="flash error" role="alert">{form.reason}</p>{/if}
	{#each data.modes as mode (mode)}
		<label class="check">
			<input type="radio" name="signup" value={mode} checked={data.signup === mode} />
			<span><b>{mode}</b>: {WHAT[mode]()}</span>
		</label>
	{/each}
	<button class="button primary">{m.ui_team_save()}</button>
</form>

<form method="POST" action="?/alerts" class="panel form" id="alerts">
	<h2>{m.ui_admin_alerts()}</h2>
	{#snippet operations()}<a href="/admin/ops">{m.ui_admin_operations()}</a>{/snippet}
	<p class="muted small">
		<Words message={m.ui_admin_alerts_intro} parts={{ operations }} />
	</p>
	{#if form?.alertsDone}<p class="flash" role="status">{form.alertsDone}</p>{/if}
	{#if form?.alertsReason}<p class="flash error" role="alert">{form.alertsReason}</p>{/if}
	<p class="small">
		{data.alerts.connected ? m.ui_admin_alerts_connected() : m.ui_admin_alerts_none()}
		{#if data.alerts.connected && data.alerts.origin}{#snippet origin()}<code
					>{data.alerts.origin}</code
				>{/snippet}<Words message={m.ui_admin_links_point_at} parts={{ origin }} />{/if}
	</p>
	<label>
		<span>{data.alerts.connected ? m.ui_admin_replace_webhook() : m.ui_admin_slack_webhook()}</span>
		<input
			type="text"
			name="webhook"
			placeholder={m.ui_team_https_hooks_slack_com_services()}
			autocomplete="off"
		/>
	</label>
	<div class="buttons">
		<button class="button primary">{m.ui_admin_save_and_test()}</button>
		{#if data.alerts.connected}
			<button class="button" formaction="?/testAlert">{m.ui_admin_send_a_test()}</button>
			<button class="button danger" name="remove" value="1">{m.ui_admin_turn_off()}</button>
		{/if}
	</div>
</form>

<form method="POST" action="?/tier" class="panel form">
	<h2>{m.ui_admin_default_tier()}</h2>
	<p class="muted small">
		{m.ui_admin_new_tenants_start_on_this()}
	</p>
	<label>
		<span>{m.ui_admin_tier_for_new_tenants()}</span>
		<select name="tier">
			{#each data.tiers as t (t.id)}<option value={t.id} selected={t.id === data.defaultTierId}
					>{t.name}</option
				>{/each}
		</select>
	</label>
	<button class="button primary">{m.ui_team_save()}</button>
</form>

<ServiceSettings settings={data.settings} {form} />

<style>
	.buttons {
		display: flex;
		gap: 0.5rem;
		flex-wrap: wrap;
	}
</style>
