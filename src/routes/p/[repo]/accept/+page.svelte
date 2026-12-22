<script lang="ts">
	import { m } from '#lib/text.ts';
	import Words from '#lib/components/Words.svelte';
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import Evidence from '#lib/components/Evidence.svelte';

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
	// Names from the files and GitHub: the same in every language.
	const ACCEPT = 'accept';
	const SETTINGS_FILE = '.projectmagic.yml';
	const INTERNAL = 'internal';
	const ALL = 'all';
</script>

{#snippet keyName()}<code>{ACCEPT}</code>{/snippet}
{#snippet fileName()}<code>{SETTINGS_FILE}</code>{/snippet}
{#snippet internalName()}<code>{INTERNAL}</code>{/snippet}
{#snippet allName()}<code>{ALL}</code>{/snippet}

<svelte:head
	><title>{m.project_accept_title({ project: page.data.project.name })}</title></svelte:head
>

<h2>{m.ui_project_accept_built_items()}</h2>

{#if data.accepted || data.skipped}
	<p role="status">
		{#if data.accepted}{data.pendingMerge
				? m.project_accepted_pending({ count: data.accepted, main: data.main })
				: m.project_accepted({ count: data.accepted })}{/if}
		{#if data.skipped}
			{m.project_skipped({ count: data.skipped })}{/if}
	</p>
{/if}
{#if form?.message}
	<p class="error" role="alert">
		{form.message}
		{#if form.reauth}<a href="/auth/github?next={encodeURIComponent(page.url.pathname)}"
				>{m.ui_team_sign_in_again()}</a
			>{/if}
	</p>
{/if}

{#if data.policy === 'none'}
	<p class="intro">
		<Words
			message={m.project_accept_by_hand}
			parts={{ key: keyName, file: fileName, internal: internalName, all: allName }}
		/>
	</p>
{:else}
	<p class="intro muted">
		{#if data.policy === 'internal'}
			{m.ui_project_this_projects_rule_covers_internal()}
		{:else}
			{m.ui_project_this_projects_rule_covers_every()}
		{/if}
		{#if data.auto}{m.ui_project_an_item_whose_pull_request()}{/if}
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
								{i.change} ·
								<a href="{base}/i/{encodeURIComponent(i.id)}">{m.project_open_item({ id: i.id })}</a
								>
							</div>
						</div>
					</li>
				{/each}
			</ul>
			<button class="button primary" disabled={saving || !count} aria-busy={saving}
				>{saving ? m.project_accepting() : m.project_accept_count({ count })}</button
			>
		</form>
	{:else}
		<p>{m.ui_project_the_rule_covers_no_built()}</p>
	{/if}

	{#if data.waiting.length}
		<h3>{m.ui_project_still_waiting_for_a_person()}</h3>
		<ul>
			{#each data.waiting as i (i.id)}
				<li>
					<div>
						<a href="{base}/i/{encodeURIComponent(i.id)}"><code>{i.id}</code> {@html i.titleHtml}</a
						>
						<div class="muted small">
							{m.project_because({ why: i.why ?? '' })}{#if i.waitingHtml}{m.project_waiting_on()}
								{@html i.waitingHtml}{/if}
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
