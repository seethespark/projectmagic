<script lang="ts">
	import Words from '#lib/components/Words.svelte';
	import { m, say } from '#lib/text.ts';
	import PublicPage from '#lib/components/PublicPage.svelte';
	import { page } from '$app/state';

	let { data, form } = $props();
	// Bound, so that a name typed before the page is ready is kept (BUG28).
	let name = $derived(form && 'name' in form ? form.name : '');
</script>

<svelte:head>
	<title>{m.ui_invite_invitation_project_magic()}</title>
	<!-- Keeps the token in the address from other sites. Not `no-referrer`: that sends this page's form with
	     `Origin: null`, which the cross-site check refuses (BUG25). -->
	<meta name="referrer" content="same-origin" />
</svelte:head>

{#snippet body()}
	<div class="admin">
		<h1>{m.ui_invite_invitation()}</h1>
		{#if !data.invitation}
			<p class="panel">{m.ui_invite_this_invitation_has_expired_or()}</p>
		{:else if !data.forYou}
			<p class="panel">
				{#snippet team()}<b>{data.invitation?.tenantName}</b>{/snippet}
				{#snippet to()}<b>{data.invitation?.to}</b>{/snippet}
				{#snippet me()}<b>{data.me}</b>{/snippet}
				<Words
					message={data.invitation.to?.includes('@') ? m.invite_for_address : m.invite_for_github}
					values={{ to_plain: data.invitation.to }}
					parts={{ team, to, me }}
				/>
			</p>
		{:else}
			<form method="POST" class="panel form">
				<p>
					{#snippet team()}<b>{data.invitation?.tenantName}</b>{/snippet}
					{#snippet me()}<b>{data.me}</b>{/snippet}
					<Words
						message={data.invitation.role === 'admin'
							? data.me
								? m.invite_join_admin_as
								: m.invite_join_admin
							: data.me
								? m.invite_join_member_as
								: m.invite_join_member}
						parts={data.me ? { team, me } : { team }}
					/>
				</p>
				{#if form?.problem}<p class="flash error" role="alert">{say(form.problem)}</p>{/if}
				{#if data.byEmail}
					<p class="muted small">
						{#snippet email()}<b>{data.byEmail?.email}</b>{/snippet}
						<Words message={m.invite_sign_in_with_email} parts={{ email }} />
					</p>
					{#if !data.byEmail.known}
						<label>
							<span>{m.ui_invite_your_name()}</span>
							<input
								type="text"
								name="name"
								autocomplete="name"
								minlength="2"
								maxlength="80"
								bind:value={name}
								required
							/>
							<small class="muted">{m.ui_invite_your_team_sees_it_and()}</small>
						</label>
					{/if}
				{/if}
				<button class="button primary">{m.ui_welcome_join()}</button>
			</form>
			{#if data.byEmail}
				<p class="muted small">
					{#snippet link()}<a href="/signin?next={encodeURIComponent(page.url.pathname)}"
							>{m.ui_invite_sign_in_with_it()}</a
						>{/snippet}
					<Words message={m.invite_have_github} parts={{ link }} />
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
