<script lang="ts">
	import Words from '#lib/components/Words.svelte';
	import { m } from '#lib/text.ts';
	import { page } from '$app/state';

	let { data, form } = $props();
	// Bound, so that what is typed before the page is ready is kept (BUG29).
	let email = $derived(form?.email ?? '');
	const next = $derived(page.url.searchParams.get('next'));
</script>

<svelte:head><title>{m.ui_signin_sign_in_project_magic()}</title></svelte:head>

<main>
	<a class="brand" href="/"
		><span class="mark">{m.ui_signin_m()}</span><span>{m.ui_signin_project_magic()}</span></a
	>
	<div class="card">
		<h1>{m.ui_signin_sign_in()}</h1>
		{#if data.message}<p class="error" role="alert">{data.message}</p>{/if}
		{#if data.signup === 'approval'}
			<div class="preview">
				<span class="tag">{m.ui_signin_preview()}</span>
				<p>
					{m.ui_signin_project_magic_is_in_preview()}
				</p>
			</div>
		{/if}
		<a class="button primary" href={data.href}>{m.ui_signin_sign_in_with_github()}</a>
		{#if data.signup === 'approval'}
			<p class="muted small">
				{m.ui_signin_sign_in_with_github_to()}
			</p>
		{:else if data.signup === 'open'}
			<p class="muted small">
				{m.ui_signin_sign_in_with_github_to_2()}
			</p>
		{:else}
			<p class="muted small">
				{#snippet guide()}<a href="https://github.com/seethespark/projectmagic#setting-up"
						>{m.ui_signin_the_setup_guide()}</a
					>{/snippet}
				<Words message={m.signin_invited_only} parts={{ guide }} />
			</p>
		{/if}
		{#if data.byEmail}
			<section class="by-email" aria-labelledby="by-email">
				<h2 id="by-email">{m.ui_signin_no_github_account()}</h2>
				{#if form?.sent}
					<p class="small" role="status">
						{#snippet email()}<b>{form.sent}</b>{/snippet}
						<Words message={m.signin_link_sent} parts={{ email }} />
					</p>
				{:else}
					<p class="muted small">{m.ui_signin_if_a_team_invited_you()}</p>
					{#if form?.reason}<p class="error small" role="alert">{form.reason}</p>{/if}
					<form
						method="POST"
						action="?/email{next ? `&next=${encodeURIComponent(next)}` : ''}"
						class="form"
					>
						<input
							type="email"
							name="email"
							aria-label={m.ui_signin_email_address()}
							placeholder={m.ui_signin_email_address()}
							autocomplete="email"
							maxlength="254"
							bind:value={email}
							required
						/>
						<button class="button">{m.ui_signin_email_me_a_link()}</button>
					</form>
				{/if}
			</section>
		{/if}
	</div>
</main>

<style>
	main {
		min-height: 100vh;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 1.5rem;
		padding: 1.5rem;
	}
	.brand {
		display: flex;
		align-items: center;
		gap: 0.55rem;
		font: 400 22px var(--serif);
		text-decoration: none;
	}
	.mark {
		display: grid;
		place-items: center;
		width: 30px;
		height: 30px;
		border-radius: 6px;
		background: var(--text);
		color: var(--bg);
		font: 700 19px var(--serif);
	}
	.card {
		background: var(--card);
		border: 1px solid var(--line);
		border-radius: 12px;
		padding: 1.6rem 1.8rem;
		max-width: 26rem;
		width: 100%;
		display: flex;
		flex-direction: column;
		gap: 1rem;
		align-items: start;
	}
	h1 {
		font-size: 28px;
	}
	.button {
		padding: 0.55rem 1rem;
		font-size: 14px;
	}
	.preview {
		background: var(--warn-bg);
		color: var(--warn);
		border-radius: 8px;
		padding: 0.75rem 0.9rem;
		display: flex;
		flex-direction: column;
		align-items: start;
		gap: 0.4rem;
		font-size: 14px;
	}
	.preview p {
		margin: 0;
	}
	.tag {
		font: 600 10.5px/16px var(--sans);
		letter-spacing: 0.04em;
		text-transform: uppercase;
		border: 1px solid var(--warn);
		border-radius: 4px;
		padding: 0 0.35rem;
	}
	.error {
		color: var(--danger);
		margin: 0;
	}
	.by-email {
		border-top: 1px solid var(--line);
		padding-top: 1rem;
		width: 100%;
		display: flex;
		flex-direction: column;
		gap: 0.6rem;
	}
	.by-email h2 {
		font-size: 18px;
		margin: 0;
	}
	.small {
		font-size: 13px;
		margin: 0;
	}
</style>
