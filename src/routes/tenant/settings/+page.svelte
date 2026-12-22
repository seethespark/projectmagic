<script lang="ts">
	import Words from '#lib/components/Words.svelte';
	import { m } from '#lib/text.ts';
	import { page } from '$app/state';
	import { ago } from '#lib/format.ts';
	let { data, form } = $props();
</script>

<svelte:head><title>{m.ui_team_team_settings_project_magic()}</title></svelte:head>

<form method="POST" action="?/save" class="panel form">
	{#if form?.done}<p class="flash" role="status">{form.done}</p>{/if}
	{#if form?.reason}<p class="flash error" role="alert">{form.reason}</p>{/if}
	<label>
		<span>{m.ui_welcome_name()}</span>
		<input type="text" name="name" value={data.name} maxlength="80" required />
	</label>
	<p class="muted small">
		{#snippet address()}<code>{data.slug}</code>{/snippet}
		<Words message={m.team_address_fixed} parts={{ address }} />
	</p>
	<label class="check">
		<input type="checkbox" name="ai" checked={data.settings.aiEnabled} />
		<span>{m.ui_team_use_ai_features_proposed_statuses()}</span>
	</label>
	<label class="check">
		<input type="checkbox" name="batch" checked={data.settings.batchEditsDefault} />
		<span>{m.ui_team_batch_edits_are_on_by()}</span>
	</label>
	<button class="button primary">{m.ui_team_save()}</button>
</form>

{#if data.slackApp}
	<section class="panel form" id="slack-app">
		<h2>{m.ui_settings_slack()}</h2>
		{#if form?.appDone}<p class="flash" role="status">{form.appDone}</p>{/if}
		{#if form?.appReason}<p class="flash error" role="alert">{form.appReason}</p>{/if}
		{#if page.url.searchParams.get('slack') === 'added' && data.slackApp.workspace}
			<p class="flash" role="status">
				{m.team_slack_connected_to({ workspace: data.slackApp.workspace })}
			</p>
		{/if}
		<p class="muted small">
			{m.ui_team_each_member_who_links_their()}
		</p>
		{#if data.slackApp.workspace}
			<p>
				{#snippet workspace()}<b>{data.slackApp?.workspace}</b>{/snippet}
				<Words
					message={m.team_slack_linked}
					values={{ count: data.slackApp.linked }}
					parts={{ workspace }}
				/>
			</p>
			{#if data.slackApp.lastError}
				<p class="flash error" role="alert">
					{#snippet error()}<code>{data.slackApp?.lastError}</code>{/snippet}
					<Words message={m.team_slack_refused} parts={{ error }} />
				</p>
			{/if}
			<div class="row">
				<form method="POST" action="?/slackApp">
					<button class="button">{m.ui_team_connect_again()}</button>
				</form>
				<form method="POST" action="?/slackAppRemove">
					<button class="button">{m.ui_team_disconnect()}</button>
				</form>
			</div>
		{:else}
			<form method="POST" action="?/slackApp">
				<button class="button primary">{m.ui_team_connect_slack()}</button>
			</form>
			<p class="muted small">
				{m.ui_team_you_choose_the_workspace_in()}
			</p>
		{/if}
	</section>
{/if}

{#if data.slack}
	<section class="panel form" id="slack">
		<h2>{m.ui_team_daily_digest_to_a_slack()}</h2>
		{#if form?.slackDone}<p class="flash" role="status">{form.slackDone}</p>{/if}
		{#if form?.slackReason}<p class="flash error" role="alert">{form.slackReason}</p>{/if}
		<p class="muted small">
			{m.ui_team_each_morning_after_the_sync()}
		</p>
		{#if data.slack.connected}
			<p>{m.ui_team_a_webhook_is_set()}</p>
			{#if data.slack.lastError}
				<!-- A webhook Slack refuses fails every morning unseen without this (PM54). -->
				<p class="flash error" role="alert">
					{data.slack.failedAt
						? m.team_digest_failed_when({
								when: ago(data.slack.failedAt),
								error: data.slack.lastError
							})
						: m.team_digest_failed({ error: data.slack.lastError })}
				</p>
			{/if}
			<div class="row">
				<form method="POST" action="?/digest">
					<button class="button">{m.ui_team_send_now()}</button>
				</form>
				<form method="POST" action="?/slack">
					<input type="hidden" name="remove" value="yes" />
					<button class="button">{m.ui_team_remove()}</button>
				</form>
			</div>
		{/if}
		<form method="POST" action="?/slack">
			<label>
				<span>{data.slack.connected ? m.team_replace_webhook() : m.team_webhook_url()}</span>
				<input
					type="url"
					name="webhook"
					placeholder={m.ui_team_https_hooks_slack_com_services()}
					autocomplete="off"
					required
				/>
			</label>
			<p class="muted small">
				{#snippet feature()}<em>{m.ui_team_incoming_webhooks()}</em>{/snippet}
				<Words message={m.team_webhook_how} parts={{ feature }} />
			</p>
			<button class="button primary">{m.ui_team_save_webhook()}</button>
		</form>
	</section>
{/if}

<style>
	section {
		margin-top: 1.5rem;
	}
	h2 {
		font-size: 1rem;
		margin: 0;
	}
	.row {
		display: flex;
		gap: 0.5rem;
	}
</style>
