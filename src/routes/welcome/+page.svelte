<script lang="ts">
	import Words from '#lib/components/Words.svelte';
	import { m, say } from '#lib/text.ts';
	import { untrack } from 'svelte';
	import { slugify } from '#lib/core/tenants.ts';

	let { data, form } = $props();
	// What was typed, kept when the form comes back with a problem.
	const typed = untrack(() => {
		const f = form as { name?: string; email?: string } | null;
		return { name: f?.name ?? '', email: f?.email ?? '' };
	});
	let name = $state(typed.name);
	let slug = $state('');
	let touched = $state(false);
	$effect(() => {
		if (!touched) slug = slugify(name);
	});
</script>

<svelte:head><title>{m.ui_welcome_welcome_project_magic()}</title></svelte:head>

<div class="admin">
	<h1>{m.ui_welcome_welcome_to_project_magic()}</h1>

	{#if data.tenants.length}
		<p class="muted">
			{#snippet link()}<a href="/">{m.ui_welcome_go_to_it()}</a>{/snippet}
			<Words
				message={data.canCreate ? m.welcome_already_in_or_create : m.welcome_already_in}
				values={{ teams: data.tenants.map((t) => t.name).join(', ') }}
				parts={{ link }}
			/>
		</p>
	{:else}
		<p class="muted">
			{data.canCreate ? m.welcome_no_team_create() : m.welcome_no_team_ask()}
		</p>
	{/if}

	{#if data.full}
		<p class="flash error" role="alert">
			{m.welcome_team_full({ team: data.full })}
		</p>
	{/if}

	{#if data.invitations.length}
		<section class="panel">
			<h2>{m.ui_welcome_you_have_been_invited()}</h2>
			{#if form?.accept}<p class="flash error" role="alert">{say(form.accept)}</p>{/if}
			{#each data.invitations as i (i.id)}
				<form method="POST" action="?/accept" class="row">
					<input type="hidden" name="invitation" value={i.id} />
					<span
						><b>{i.tenantName}</b>
						<span class="muted small"
							>{i.role === 'admin' ? m.words_as_admin() : m.words_as_member()}</span
						></span
					>
					<button class="button primary">{m.ui_welcome_join()}</button>
				</form>
			{/each}
		</section>
	{/if}

	{#if data.canCreate}
		<form method="POST" action="?/create" class="panel form">
			<h2>{m.ui_welcome_create_a_team()}</h2>
			{#if form?.reason}<p class="flash error" role="alert">{form.reason}</p>{/if}
			<label>
				<span>{m.ui_welcome_name()}</span>
				<input type="text" name="name" bind:value={name} maxlength="80" required />
			</label>
			<label>
				<span>{m.ui_welcome_address()}</span>
				<input
					type="text"
					name="slug"
					bind:value={slug}
					oninput={() => (touched = true)}
					maxlength="40"
					pattern="[a-z0-9\-]+"
					aria-describedby="slug-help"
				/>
				<small id="slug-help" class="muted">{m.ui_welcome_lower_case_letters_numbers_and()}</small>
			</label>
			{#if data.askEmail}
				<label>
					<span>{m.ui_welcome_your_email_address_optional()}</span>
					<input
						type="email"
						name="email"
						autocomplete="email"
						maxlength="254"
						value={typed.email}
						aria-describedby="email-help"
					/>
					<small id="email-help" class="muted">{m.ui_welcome_for_a_daily_email_of()}</small>
				</label>
			{/if}
			{#if data.waits}
				<p class="muted small">
					{m.ui_welcome_new_teams_wait_for_approval()}
				</p>
			{/if}
			<button class="button primary">{m.ui_welcome_create_team()}</button>
		</form>
	{:else if data.needsGithub}
		<p class="panel">
			{m.ui_welcome_creating_a_team_needs_a()}
		</p>
	{:else}
		<p class="panel">
			{m.ui_welcome_creating_teams_is_closed_ask()}
		</p>
	{/if}
</div>

<style>
	.row {
		display: flex;
		gap: 1rem;
		align-items: center;
	}
</style>
