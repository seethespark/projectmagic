<script lang="ts">
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import Evidence from '#lib/components/Evidence.svelte';
	import { plural } from '#lib/format.ts';

	let { data, form } = $props();
	const base = $derived(page.data.project.base as string);
	// Every item starts ticked except one whose CI failed. What is kept is the person's changes to
	// that, so an item that becomes covered while the page is open arrives as it should.
	let changed = $state<string[]>([]);
	let saving = $state(false);
	type Row = (typeof data.covered)[number];
	const ticked = (i: Row) => (i.evidence.ci !== 'failure') !== changed.includes(i.seen);
	const count = $derived(data.covered.filter(ticked).length);
	const toggle = (seen: string) =>
		(changed = changed.includes(seen) ? changed.filter((s) => s !== seen) : [...changed, seen]);
</script>

<svelte:head><title>Accept · {page.data.project.name}</title></svelte:head>

<h2>Accept built items</h2>

{#if data.accepted || data.skipped}
	<p role="status">
		{#if data.accepted}Accepted {plural(data.accepted, 'item')}{#if data.pendingMerge}; {data.accepted ===
				1
					? 'it reaches'
					: 'they reach'}
				{data.main}
				when the edits PR is merged{/if}.{/if}
		{#if data.skipped}
			{plural(data.skipped, 'item')} changed meanwhile, so {data.skipped === 1
				? 'it was'
				: 'they were'}
			left alone.{/if}
	</p>
{/if}
{#if form?.message}
	<p class="error" role="alert">
		{form.message}
		{#if form.reauth}<a href="/auth/github?next={encodeURIComponent(page.url.pathname)}"
				>Sign in again</a
			>{/if}
	</p>
{/if}

{#if data.policy === 'none'}
	<p class="intro">
		This project accepts each built item by hand. To accept several at once, set
		<code>accept</code> in <code>.projectmagic.yml</code> to <code>internal</code>, which covers
		changes customers won’t notice, or to <code>all</code>.
	</p>
{:else}
	<p class="intro muted">
		{#if data.policy === 'internal'}
			This project’s rule covers internal changes: routine ones, and reviewed ones once a person has
			approved the pull request. Customer-facing changes wait for a person.
		{:else}
			This project’s rule covers every built item, except one that waits on something specific.
		{/if}
		{#if data.auto}An item whose pull request passed CI is accepted automatically after a sync.{/if}
	</p>

	{#if data.covered.length}
		<form
			method="POST"
			use:enhance={() => {
				saving = true;
				return async ({ update }) => {
					await update();
					saving = false;
				};
			}}
		>
			<ul>
				{#each data.covered as i (i.seen)}
					<li>
						<input
							type="checkbox"
							id="pick-{i.id}"
							name="item"
							value={i.seen}
							checked={ticked(i)}
							onchange={() => toggle(i.seen)}
						/>
						<div>
							<label for="pick-{i.id}"><code>{i.id}</code> {@html i.titleHtml}</label>
							<div class="small"><Evidence evidence={i.evidence} /></div>
							<div class="muted small">
								{i.change} · <a href="{base}/i/{encodeURIComponent(i.id)}">Open {i.id}</a>
							</div>
						</div>
					</li>
				{/each}
			</ul>
			<button class="button primary" disabled={saving || !count} aria-busy={saving}
				>{saving ? 'Accepting…' : `Accept ${plural(count, 'item')}`}</button
			>
		</form>
	{:else}
		<p>The rule covers no built items right now.</p>
	{/if}

	{#if data.waiting.length}
		<h3>Still waiting for a person</h3>
		<ul>
			{#each data.waiting as i (i.id)}
				<li>
					<div>
						<a href="{base}/i/{encodeURIComponent(i.id)}"><code>{i.id}</code> {@html i.titleHtml}</a
						>
						<div class="muted small">
							Because {i.why}{#if i.waitingHtml}. Waiting on {@html i.waitingHtml}{/if}
						</div>
					</div>
				</li>
			{/each}
		</ul>
	{/if}
{/if}

<style>
	h2 {
		font: 24px var(--serif);
		margin: 0 0 0.6rem;
	}
	h3 {
		font: 18px var(--serif);
		margin: 2rem 0 0.4rem;
	}
	.intro {
		max-width: 42rem;
	}
	ul {
		list-style: none;
		padding: 0;
		margin: 0 0 1.2rem;
		max-width: 48rem;
	}
	li {
		display: flex;
		gap: 0.7rem;
		align-items: start;
		padding: 0.7rem 0;
		border-bottom: 1px solid var(--line);
	}
	input {
		margin-top: 0.3rem;
	}
	.small {
		font-size: 12.5px;
	}
</style>
