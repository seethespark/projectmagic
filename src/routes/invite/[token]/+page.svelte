<script lang="ts">
	import { say } from '#lib/text.ts';
	import PublicPage from '#lib/components/PublicPage.svelte';
	import { page } from '$app/state';

	let { data, form } = $props();
</script>

<svelte:head>
	<title>Invitation · Project Magic</title>
	<!-- Keeps the token in the address from other sites. Not `no-referrer`: that sends this page's form with
	     `Origin: null`, which the cross-site check refuses (BUG25). -->
	<meta name="referrer" content="same-origin" />
</svelte:head>

{#snippet body()}
	<div class="admin">
		<h1>Invitation</h1>
		{#if !data.invitation}
			<p class="panel">This invitation has expired or was withdrawn. Ask for a new one.</p>
		{:else if !data.forYou}
			<p class="panel">
				This invitation to <b>{data.invitation.tenantName}</b> is for
				{#if !data.invitation.to?.includes('@')}the GitHub account{/if}
				<b>{data.invitation.to}</b>, and you are signed in as <b>{data.me}</b>. Sign out and sign in
				as {data.invitation.to} to accept it.
			</p>
		{:else}
			<form method="POST" class="panel form">
				<p>
					Join <b>{data.invitation.tenantName}</b> as {data.invitation.role === 'admin'
						? 'an admin'
						: 'a member'}{#if data.me}, as <b>{data.me}</b>{/if}.
				</p>
				{#if form?.problem}<p class="flash error" role="alert">{say(form.problem)}</p>{/if}
				{#if data.byEmail}
					<p class="muted small">
						You will sign in with <b>{data.byEmail.email}</b>: we send a link to it each time, and
						there is no password.
					</p>
					{#if !data.byEmail.known}
						<label>
							<span>Your name</span>
							<input
								type="text"
								name="name"
								autocomplete="name"
								minlength="2"
								maxlength="80"
								value={form && 'name' in form ? form.name : ''}
								required
							/>
							<small class="muted"
								>Your team sees it, and it is written in the repository with the edits you make.</small
							>
						</label>
					{/if}
				{/if}
				<button class="button primary">Join</button>
			</form>
			{#if data.byEmail}
				<p class="muted small">
					Have a GitHub account?
					<a href="/signin?next={encodeURIComponent(page.url.pathname)}">Sign in with it</a> and join
					as that instead.
				</p>
			{/if}
		{/if}
	</div>
{/snippet}

{#if page.data.user}
	{@render body()}
{:else}
	<PublicPage>{@render body()}</PublicPage>
{/if}
