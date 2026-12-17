<script lang="ts">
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
</script>

{#if prompt?.kind === 'ask'}
	<section class="panel form ask" aria-labelledby="ask-email">
		<h2 id="ask-email">Get this by email?</h2>
		<p>
			A daily email of what is waiting on a person, sent only when something is. Your address is
			used for nothing else, and you can stop it at any time.
			{#if slack}
				Or <a href="/tenant/settings#slack">send it to your team’s Slack</a>.
			{/if}
		</p>
		{#if reason}<p class="flash error" role="alert">{reason}</p>{/if}
		<div class="answers">
			<form method="POST" action="/?/email">
				<input
					type="email"
					name="email"
					aria-label="Email address"
					placeholder="Email address"
					autocomplete="email"
					maxlength="254"
					value={typed ?? ''}
					required
				/>
				<button class="button primary">Send a link to confirm it</button>
			</form>
			<form method="POST" action="/?/emailNo"><button class="button">No thanks</button></form>
		</div>
	</section>
{:else if prompt}
	{#if reason && prompt.kind !== 'refused'}<p class="flash error" role="alert">{reason}</p>{/if}
	<p class="waiting" role="status">
		{#if prompt.kind === 'refused'}
			Email to <b>{prompt.email}</b> was refused, so nothing is sent to it.
			<a href="/settings#email">Change it in Settings</a>.
		{:else}
			<b>{prompt.email}</b> isn’t confirmed yet. Open the link in the email sent to it, or
			<a href="/settings#email">send it again or remove it in Settings</a>.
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
