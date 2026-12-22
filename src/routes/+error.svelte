<script lang="ts">
	// Any error a page meets (PM48). A recorded one carries a reference, which the person can quote,
	// and which the Feedback dialog takes with it so a report finds the record.
	import { page } from '$app/state';
	import { helpFor } from '#lib/core/help.ts';
	import { CONTACT } from '#lib/site.ts';
	import { m } from '#lib/text.ts';
	import FeedbackButton from '#lib/components/FeedbackButton.svelte';
	import Words from '#lib/components/Words.svelte';

	let feedback = $state<ReturnType<typeof FeedbackButton> | null>(null);
	const status = $derived(page.status);
	const ref = $derived(page.error?.ref ?? null);
	const title = $derived(
		status === 404
			? m.ui_error_not_found()
			: status === 403
				? m.ui_error_not_allowed()
				: status === 401
					? m.ui_error_sign_in_first()
					: m.ui_error_something_went_wrong()
	);
</script>

<svelte:head><title>{m.ui_error_page_title({ title })}</title></svelte:head>

<div class="error-page">
	<p class="code muted">{status}</p>
	<h1>{title}</h1>
	<p>
		{#if status === 404}
			{m.ui_error_theres_nothing_here_or_it()}
		{:else if status >= 500}
			{m.ui_error_recorded({ message: page.error?.message ?? m.ui_error_our_side() })}
		{:else}
			{page.error?.message}
		{/if}
	</p>
	{#if ref}
		{#snippet reference()}<code>{ref}</code>{/snippet}
		<p class="ref"><Words message={m.ui_error_reference} parts={{ reference }} /></p>
	{/if}
	<div class="actions">
		<a class="button primary" href="/">{m.ui_error_go_to_the_overview()}</a>
		{#if status >= 500}
			<button type="button" class="button" onclick={() => location.reload()}
				>{m.ui_error_try_again()}</button
			>
			{#if page.data.user}
				<button
					type="button"
					class="button"
					onclick={() =>
						feedback?.open(
							`Something broke on ${page.url.pathname}${ref ? ` (reference ${ref})` : ''}: `
						)}>{m.problem_write_to_us()}</button
				>
			{:else}
				<!-- Feedback needs a sign-in, so anyone else writes to us, with the reference (PM98). -->
				<a
					class="button"
					href="mailto:{CONTACT}?subject={encodeURIComponent(
						m.problem_report_subject({ ref: ref ?? '' }).trim()
					)}">{m.problem_write_to_us()}</a
				>
			{/if}
		{/if}
		<a class="button" href={helpFor(null, status)}>{m.problem_get_help()}</a>
	</div>
</div>
<FeedbackButton bind:this={feedback} trigger={false} />

<style>
	.error-page {
		max-width: 36rem;
		margin: 4rem auto;
		padding: 0 1rem;
	}
	.code {
		font-family: var(--mono);
		margin: 0;
	}
	h1 {
		margin: 0.25rem 0 1rem;
	}
	.ref code {
		font-family: var(--mono);
		background: var(--surface-2);
		padding: 0.1rem 0.4rem;
		border-radius: var(--radius);
		user-select: all;
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		margin-top: 1.5rem;
	}
</style>
