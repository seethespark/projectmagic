<script lang="ts">
	import Words from '#lib/components/Words.svelte';
	import { m } from '#lib/text.ts';
	import PublicPage from '#lib/components/PublicPage.svelte';

	let { data } = $props();
</script>

<svelte:head>
	<title>{m.ui_signin_sign_in_project_magic()}</title>
	<meta name="robots" content="noindex" />
	<!-- Keeps the token in the address from other sites. Not `no-referrer`: that sends this page's form with
	     `Origin: null`, which the cross-site check refuses (BUG25). -->
	<meta name="referrer" content="same-origin" />
</svelte:head>

<PublicPage>
	<div class="admin">
		{#if data.link}
			<h1>{m.ui_signin_sign_in_to_project_magic()}</h1>
			<p>
				{#snippet name()}<b>{data.link?.name}</b>{/snippet}
				<Words message={m.signin_as_on_this_device} parts={{ name }} />
			</p>
			<form method="POST"><button class="button primary">{m.ui_signin_sign_in()}</button></form>
		{:else}
			<h1>{m.ui_signin_this_link_no_longer_works()}</h1>
			<p>
				{#snippet link()}<a href="/signin">{m.ui_signin_get_a_new_one()}</a>{/snippet}
				<Words message={m.signin_link_works_once} parts={{ link }} />
			</p>
		{/if}
	</div>
</PublicPage>
