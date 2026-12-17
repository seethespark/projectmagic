<script lang="ts">
	import { ago } from '#lib/format.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const p = $derived(data.project);
	const a = $derived(data.approve);
</script>

<svelte:head><title>Edits that need a review · {p.name} · Project Magic</title></svelte:head>

<section class="text">
	<h2>Edits that need a review</h2>
	{#if form?.done}<p class="flash" role="status">{form.done}</p>{/if}
	{#if form?.reason}<p class="flash error" role="alert">{form.reason}</p>{/if}

	<p>
		Edits made here reach {p.main} through a pull request. If {p.main} needs a review first, they wait
		until someone approves it on GitHub. Project Magic can approve them instead, so they land at once.
	</p>
	<p>It approves a pull request only when:</p>
	<ul>
		<li>every commit on it is an edit someone made here, and they may edit this project</li>
		<li>
			it changes only the backlog, bugs, epics and plan files. Documents, agents’ instructions,
			workflows and <code>.projectmagic.yml</code> still wait for a person
		</li>
	</ul>
	<p>
		Required checks must still pass, and a code owner’s review may still be needed. If GitHub
		refuses the merge anyway, the approval is withdrawn.
	</p>
	<p>
		<strong>With this on, nobody else reviews a change to the backlog</strong>, and agents act on
		what it says. Only an admin of the repository on GitHub can turn it on.
	</p>

	{#if a.available}
		<p role="status">
			It is <b>{a.on ? 'on' : 'off'}</b>{#if a.on && a.at}, turned on {ago(a.at)}{a.by
					? ` by ${a.by}`
					: ''}{/if}.
		</p>
		<form method="POST">
			<input type="hidden" name="on" value={a.on ? '0' : '1'} />
			<button class="button" class:primary={!a.on}
				>{a.on ? 'Stop approving these edits' : 'Approve these edits'}</button
			>
		</form>
		{#if a.on && p.edits?.state === 'pending'}
			<p>Press <b>Merge</b> above to send the edits already waiting.</p>
		{/if}
	{:else}
		<p class="muted">This isn’t available yet: the database needs migration 018.</p>
	{/if}
</section>

<style>
	.text {
		max-width: 42rem;
	}
	.text li {
		margin-bottom: 0.3rem;
	}
</style>
