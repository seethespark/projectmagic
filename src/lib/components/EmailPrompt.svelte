<script lang="ts">
	import Words from '#lib/components/Words.svelte';
	import { m } from '#lib/text.ts';
	// Asks a person for an email address, once (PM82), or says the one they gave isn't in use yet.
	import type { EmailPrompt } from '#lib/server/email.ts';

	let {
		prompt,
		slack = false,
		reason,
		typed
	}: {
		prompt: EmailPrompt | null;
		/** Whether they could set up the team's Slack digest instead. */
		slack?: boolean;
		reason?: string;
		typed?: string;
	} = $props();
	// Bound, so that what is typed before the page is ready is kept (BUG29).
	let address = $derived(typed ?? '');
</script>

{#if prompt?.kind === 'ask'}
	<section class="panel form ask" aria-labelledby="ask-email">
		<h2 id="ask-email">{m.ui_email_get_this_by_email()}</h2>
		<p>
			{m.email_prompt_why()}
			{#if slack}
				{#snippet link()}<a href="/tenant/settings#slack">{m.ui_email_send_it_to_your_teams()}</a
					>{/snippet}
				<Words message={m.email_prompt_or_slack} parts={{ link }} />
			{/if}
		</p>
		{#if reason}<p class="flash error" role="alert">{reason}</p>{/if}
		<div class="answers">
			<form method="POST" action="/?/email">
				<input
					type="email"
					name="email"
					aria-label={m.ui_signin_email_address()}
					placeholder={m.ui_signin_email_address()}
					autocomplete="email"
					maxlength="254"
					bind:value={address}
					required
				/>
				<button class="button primary">{m.ui_settings_send_a_link_to_confirm()}</button>
			</form>
			<form method="POST" action="/?/emailNo">
				<button class="button">{m.ui_email_no_thanks()}</button>
			</form>
		</div>
	</section>
{:else if prompt}
	{#snippet email()}<b>{prompt?.email}</b>{/snippet}
	{#if reason && prompt.kind !== 'refused'}<p class="flash error" role="alert">{reason}</p>{/if}
	<p class="waiting" role="status">
		{#if prompt.kind === 'refused'}
			{#snippet link()}<a href="/settings#email">{m.ui_email_change_it_in_settings()}</a>{/snippet}
			<Words message={m.email_prompt_refused} parts={{ email, link }} />
		{:else}
			{#snippet link()}<a href="/settings#email">{m.ui_email_send_it_again_or_remove()}</a
				>{/snippet}
			<Words message={m.email_prompt_unconfirmed} parts={{ email, link }} />
		{/if}
	</p>
{/if}

<style>
	section.ask {
		max-width: none;
		margin-bottom: 1.2rem;
	}
	.ask h2 {
		margin-top: 0;
	}
	.ask p {
		max-width: 44rem;
	}
	.answers,
	.answers form {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}
	input {
		flex: 1 1 14rem;
		min-width: 0;
	}
	.waiting {
		margin-bottom: 1rem;
	}
</style>
