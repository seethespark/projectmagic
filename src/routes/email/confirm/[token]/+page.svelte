<script lang="ts">
	import PublicPage from '#lib/components/PublicPage.svelte';

	let { data } = $props();
</script>

<svelte:head>
	<title>Confirm your email · Project Magic</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<PublicPage>
	<div class="admin">
		{#if !data.link}
			<h1>This link no longer works</h1>
			<p>
				It is more than three days old, or the address has changed since. Send a new one from
				<a href="/settings#email">your settings</a>.
			</p>
		{:else if data.link.done}
			<h1>Your address is confirmed</h1>
			<p role="status">
				The daily email goes to <b>{data.link.email}</b> on mornings when something is waiting on a
				person. Change it in <a href="/settings#email">your settings</a>.
			</p>
		{:else}
			<h1>Confirm your email address</h1>
			<p>
				Send a daily email to <b>{data.link.email}</b> about the projects of
				<code>@{data.link.login}</code>, on mornings when something is waiting on a person?
			</p>
			<form method="POST"><button class="button primary">Confirm this address</button></form>
		{/if}
	</div>
</PublicPage>
