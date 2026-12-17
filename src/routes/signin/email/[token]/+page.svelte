<script lang="ts">
	import PublicPage from '#lib/components/PublicPage.svelte';

	let { data } = $props();
</script>

<svelte:head>
	<title>Sign in · Project Magic</title>
	<meta name="robots" content="noindex" />
	<meta name="referrer" content="no-referrer" />
</svelte:head>

<PublicPage>
	<div class="admin">
		{#if data.link}
			<h1>Sign in to Project Magic</h1>
			<p>As <b>{data.link.name}</b>, on this device.</p>
			<form method="POST"><button class="button primary">Sign in</button></form>
		{:else}
			<h1>This link no longer works</h1>
			<p>
				A sign-in link works once, for 15 minutes. <a href="/signin">Get a new one</a>.
			</p>
		{/if}
	</div>
</PublicPage>
