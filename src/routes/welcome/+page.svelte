<script lang="ts">
	import { say } from '#lib/text.ts';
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

<svelte:head><title>Welcome · Project Magic</title></svelte:head>

<div class="admin">
	<h1>Welcome to Project Magic</h1>

	{#if data.tenants.length}
		<p class="muted">
			You already belong to {data.tenants.map((t) => t.name).join(', ')}.
			<a href="/">Go to it</a>{#if data.canCreate}, or create another team here{/if}.
		</p>
	{:else}
		<p class="muted">
			You are not in a team yet. A team holds its people, its GitHub accounts and its settings. {#if data.canCreate}Create
				one, or ask{:else}Ask{/if} a colleague to invite you to theirs.
		</p>
	{/if}

	{#if data.full}
		<p class="flash error" role="alert">
			{data.full} is full at the moment, so you could not join it. Its admins have been told.
		</p>
	{/if}

	{#if data.invitations.length}
		<section class="panel">
			<h2>You have been invited</h2>
			{#if form?.accept}<p class="flash error" role="alert">{say(form.accept)}</p>{/if}
			{#each data.invitations as i (i.id)}
				<form method="POST" action="?/accept" class="row">
					<input type="hidden" name="invitation" value={i.id} />
					<span><b>{i.tenantName}</b> <span class="muted small">as {i.role}</span></span>
					<button class="button primary">Join</button>
				</form>
			{/each}
		</section>
	{/if}

	{#if data.canCreate}
		<form method="POST" action="?/create" class="panel form">
			<h2>Create a team</h2>
			{#if form?.reason}<p class="flash error" role="alert">{form.reason}</p>{/if}
			<label>
				<span>Name</span>
				<input type="text" name="name" bind:value={name} maxlength="80" required />
			</label>
			<label>
				<span>Address</span>
				<input
					type="text"
					name="slug"
					bind:value={slug}
					oninput={() => (touched = true)}
					maxlength="40"
					pattern="[a-z0-9\-]+"
					aria-describedby="slug-help"
				/>
				<small id="slug-help" class="muted"
					>Lower-case letters, numbers and hyphens. It cannot be changed later.</small
				>
			</label>
			{#if data.askEmail}
				<label>
					<span>Your email address (optional)</span>
					<input
						type="email"
						name="email"
						autocomplete="email"
						maxlength="254"
						value={typed.email}
						aria-describedby="email-help"
					/>
					<small id="email-help" class="muted"
						>For a daily email of what is waiting on a person, sent only when something is. It is
						used for nothing else. You can add it later in Settings.</small
					>
				</label>
			{/if}
			{#if data.waits}
				<p class="muted small">
					New teams wait for approval before they can connect GitHub. You will see a notice here
					until it is approved.
				</p>
			{/if}
			<button class="button primary">Create team</button>
		</form>
	{:else if data.needsGithub}
		<p class="panel">
			Creating a team needs a GitHub account, as its projects are read from GitHub. To join a team,
			ask one of its admins to invite you.
		</p>
	{:else}
		<p class="panel">
			Creating teams is closed. Ask a colleague who already uses Project Magic to invite you.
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
