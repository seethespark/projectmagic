<script lang="ts">
	import { m } from '#lib/text.ts';
	import { enhance } from '$app/forms';

	let { data, form } = $props();
	let busy = $state(false);

	// Going back from a linked item reloads this page without the answer. A snapshot keeps the last
	// result for the browser session, so the answer is still there, without asking the model again.
	type Result = { question?: string; html?: string; truncated?: boolean; reason?: string };
	let restored = $state<Result | null>(null);
	const shown = $derived<Result | null>(form ?? restored);
	// Bound, so that what is typed before the page is ready is kept (BUG29).
	let question = $derived(shown?.question ?? '');
	export const snapshot = {
		capture: (): Result | null => (shown ? { ...shown } : null),
		restore: (v: Result | null) => (restored = v)
	};
</script>

<svelte:head><title>{m.ui_ask_ask_project_magic()}</title></svelte:head>

<h1>{m.ui_shell_ask()}</h1>
<p class="muted">
	{m.ui_ask_a_question_about_your_projects()}
</p>

{#if !data.available}
	<p class="muted">{m.ui_ask_no_model_is_configured_so()}</p>
{:else if data.optedOut}
	<p class="muted">
		{m.ui_ask_you_have_hidden_ai_features()}
	</p>
{:else}
	<form
		method="POST"
		use:enhance={() => {
			busy = true;
			return async ({ update }) => {
				await update({ reset: false });
				busy = false;
			};
		}}
	>
		<input
			name="q"
			type="search"
			bind:value={question}
			maxlength={data.max}
			placeholder={m.ui_ask_what_is_waiting_on_me()}
			aria-label={m.ui_ask_question()}
			required
		/>
		<button class="button" disabled={busy}>{busy ? m.ui_ask_asking() : m.ui_ask_button()}</button>
	</form>

	{#if shown?.html}
		<div class="answer prose">{@html shown.html}</div>
		{#if shown.truncated}<p class="muted small">
				{m.ui_ask_the_digest_was_too_long()}
			</p>{/if}
	{:else if shown?.reason}
		<p class="error" role="alert">{shown.reason}</p>
	{/if}
{/if}

<style>
	form {
		display: flex;
		gap: 0.6rem;
		margin: 1rem 0;
	}
	input {
		flex: 1;
	}
	.answer {
		max-width: 46rem;
	}
	.small {
		font-size: 12.5px;
	}
	.error {
		color: var(--danger);
	}
</style>
