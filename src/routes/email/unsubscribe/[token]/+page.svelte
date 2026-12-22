<script lang="ts">
	import Words from '#lib/components/Words.svelte';
	import { m } from '#lib/text.ts';
	import PublicPage from '#lib/components/PublicPage.svelte';

	let { data } = $props();
</script>

<svelte:head>
	<title>{m.ui_email_stop_the_daily_email_project()}</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<PublicPage>
	<div class="admin">
		{#if !data.link}
			<h1>{m.ui_signin_this_link_no_longer_works()}</h1>
			<p>
				{#snippet settings()}<a href="/settings#email">{m.ui_email_your_settings()}</a>{/snippet}
				<Words message={m.email_address_gone} parts={{ settings }} />
			</p>
		{:else if data.link.done}
			<h1>{m.ui_email_the_daily_email_is_off()}</h1>
			<p role="status">
				{#snippet settings()}<a href="/settings#email">{m.ui_email_your_settings()}</a>{/snippet}
				{#snippet email()}<b>{data.link?.email}</b>{/snippet}
				<Words message={m.email_stopped} parts={{ email, settings }} />
			</p>
		{:else}
			<h1>{m.ui_email_stop_the_daily_email()}</h1>
			<p>
				{#snippet email()}<b>{data.link?.email}</b>{/snippet}
				{#snippet login()}<code>@{data.link?.login}</code>{/snippet}
				<Words message={m.email_goes_to} parts={{ email, login }} />
			</p>
			<form method="POST">
				<button class="button primary">{m.ui_email_stop_the_daily_email_2()}</button>
			</form>
		{/if}
	</div>
</PublicPage>
