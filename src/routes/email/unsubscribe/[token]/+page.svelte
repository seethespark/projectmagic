<script lang="ts">
	import PublicPage from '#lib/components/PublicPage.svelte';

	let { data } = $props();
</script>

<svelte:head>
	<title>Stop the daily email · Project Magic</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<PublicPage>
	<div class="admin">
		{#if !data.link}
			<h1>This link no longer works</h1>
			<p>
				The address it was for has been changed or removed, so no daily email goes to it. See
				<a href="/settings#email">your settings</a>.
			</p>
		{:else if data.link.done}
			<h1>The daily email is off</h1>
			<p role="status">
				No more go to <b>{data.link.email}</b>. Turn it on again in
				<a href="/settings#email">your settings</a>.
			</p>
		{:else}
			<h1>Stop the daily email?</h1>
			<p>
				It goes to <b>{data.link.email}</b> for <code>@{data.link.login}</code>.
			</p>
			<form method="POST"><button class="button primary">Stop the daily email</button></form>
		{/if}
	</div>
</PublicPage>
