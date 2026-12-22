<script lang="ts">
	import { ago } from '#lib/format.ts';
	import type { Kind, Outcome } from '#lib/core/communication.ts';
	import { m } from '#lib/paraglide/messages.js';

	let { data } = $props();

	const KIND: Record<Kind, () => string> = {
		sign_in: m.sent_kind_sign_in,
		invitation: m.sent_kind_invitation,
		email_confirm: m.sent_kind_email_confirm,
		daily_email: m.sent_kind_daily_email,
		daily_slack: m.sent_kind_daily_slack,
		slack_reply: m.sent_kind_slack_reply,
		team_digest: m.sent_kind_team_digest,
		alert: m.sent_kind_alert
	};
	const OUTCOME: Record<Outcome, () => string> = {
		sending: m.sent_outcome_sending,
		sent: m.sent_outcome_sent,
		refused: m.sent_outcome_refused,
		failed: m.sent_outcome_failed,
		'not set up': m.sent_outcome_not_set_up
	};
</script>

<svelte:head><title>{m.sent_page_title()}</title></svelte:head>

<p class="muted">{m.sent_intro()}</p>

{#if data.sent === null}
	<p class="muted">{m.sent_needs_migration()}</p>
{:else if data.sent.length}
	<table class="data">
		<thead>
			<tr>
				<th>{m.sent_when()}</th><th>{m.sent_what()}</th><th>{m.sent_channel()}</th>
				<th>{m.sent_to()}</th><th>{m.sent_team()}</th><th>{m.sent_outcome()}</th>
			</tr>
		</thead>
		<tbody>
			{#each data.sent as r, i (i)}
				<tr>
					<td class="muted" title={r.at}>{ago(r.at, Date.now())}</td>
					<td>{KIND[r.kind]()}</td>
					<td>{r.channel === 'email' ? m.sent_channel_email() : m.sent_channel_slack()}</td>
					<td>{r.recipient}</td>
					<td class="muted">{r.team}</td>
					<td>{OUTCOME[r.outcome]()}</td>
				</tr>
			{/each}
		</tbody>
	</table>
{:else}
	<p class="muted">{m.sent_none()}</p>
{/if}
