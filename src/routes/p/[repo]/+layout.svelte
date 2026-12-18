<script lang="ts">
	import { refreshAll } from '$app/navigation';
	import { page } from '$app/state';
	import ProjectTabs from '#lib/components/ProjectTabs.svelte';
	import { wantsReview } from '#lib/core/approve.ts';
	import { pathOf, shownUrl } from '#lib/address.ts';
	import { firstRead } from '#lib/first-read.ts';
	import { lookAgain, refreshIn } from '#lib/background-refresh.svelte.ts';
	import { ago } from '#lib/format.ts';
	import { sendInPlace } from '#lib/in-place.ts';
	import type { LayoutProps } from './$types';

	// A string so Svelte keeps the space (whitespace at a block edge is trimmed).
	const SP = ' ';

	let { children, data }: LayoutProps = $props();
	const p = $derived(data.project);
	const base = $derived(p.base);
	const tabs = $derived([
		{ href: base, label: 'List', count: p.counts.items },
		{ href: `${base}/board`, label: 'Board' },
		{ href: `${base}/epics`, label: 'Epics', count: p.counts.epics, hide: !p.counts.epics },
		{ href: `${base}/plan`, label: 'Plan', hide: !p.hasPlan },
		{ href: `${base}/done`, label: 'Done', count: p.counts.done },
		{ href: `${base}/delivery`, label: 'Delivery' },
		{ href: `${base}/branches`, label: 'Branches', count: p.counts.branches },
		{ href: `${base}/docs`, label: 'Docs' }
	]);
	// Until the first read ends, every page would say that the project has nothing in it (BUG11).
	const read = $derived(firstRead({ ...p, syncing: p.sync.syncing }));
	lookAgain(() => (read === 'reading' ? p : null));
	const b = $derived(p.batch);
	// Look again when a batch is due: loading the page is what saves it (PM25).
	$effect(() => {
		if (b.dueInMs === null) return;
		return refreshIn(b.dueInMs + 2000);
	});
	// These buttons sit above every page, the forms included, so they answer without leaving it (BUG4).
	const back = $derived(pathOf(shownUrl(page)));
	let sending = $state<string | null>(null);
	let note = $state<{ repo: string; text: string } | null>(null);
	async function inPlace(e: SubmitEvent & { currentTarget: HTMLFormElement }) {
		e.preventDefault();
		if (sending) return;
		const form = e.currentTarget;
		const repo = p.param;
		sending = form.getAttribute('action');
		note = null;
		try {
			const text = await sendInPlace(form);
			if (text) note = { repo, text };
			await refreshAll();
		} finally {
			sending = null;
		}
	}
</script>

<div class="head">
	<div>
		<p class="crumb muted">
			<a href="https://github.com/{p.owner}/{p.repo}">{p.owner}/{p.repo}</a>
		</p>
		<h1>{p.name}</h1>
	</div>
	<div class="sync">
		<!-- The last runs, for anyone wondering whether the page is current (PM50). -->
		<details class="history">
			<summary class="muted"
				>{p.lastSyncAt ? `synced ${ago(p.lastSyncAt)}` : 'not synced yet'}{p.sync.syncing
					? ' · syncing now'
					: ''}</summary
			>
			<div class="runs small">
				<p class="muted">
					Last webhook {ago(p.sync.lastWebhookAt)}. A push or a PR on GitHub syncs within seconds;
					the daily cron catches anything missed.
				</p>
				{#if p.sync.runs.length}
					<table>
						<thead><tr><th>When</th><th>Started by</th><th>Took</th><th>Result</th></tr></thead>
						<tbody>
							{#each p.sync.runs as r (r.at)}
								<tr class:bad={r.outcome !== 'ok' && r.outcome !== 'running'}>
									<td>{ago(r.at)}</td>
									<td>{r.trigger ?? '—'}</td>
									<td>{r.ms === null ? '—' : `${(r.ms / 1000).toFixed(1)} s`}</td>
									<td title={r.error ?? ''}
										>{r.outcome}{r.error ? `: ${r.error.slice(0, 80)}` : ''}</td
									>
								</tr>
							{/each}
						</tbody>
					</table>
				{:else}
					<p class="muted">No sync runs recorded yet.</p>
				{/if}
			</div>
		</details>
		<form method="POST" action="{base}/sync" onsubmit={inPlace}>
			<button class="button" disabled={!!sending}
				>{sending === `${base}/sync` ? 'Refreshing…' : 'Refresh'}</button
			>
		</form>
	</div>
</div>
{#if p.syncFailure}<p class="error" role="alert">{p.syncFailure}</p>{/if}
{#if page.url.searchParams.get('lag')}<p class="note" role="status">
		Saved on GitHub. This page may be a few seconds behind; Refresh shows it.
	</p>{/if}
{#each p.sync.held as h (h.login)}
	<p class="note" role="status">
		{h.n} edit{h.n === 1 ? ' is' : 's are'} held: {h.login} must sign in to Project Magic again before
		{h.n === 1 ? 'it' : 'they'} can be saved as them.
	</p>
{/each}
{#if note && note.repo === p.param}<p class="note" role="status">{note.text}</p>
{:else if page.url.searchParams.get('merge')}<p class="note">
		{page.url.searchParams.get('merge')}
	</p>{/if}
{#if p.edits}
	<div class="edits" role="status">
		{#if p.edits.state === 'pending'}
			<span>
				Edits are waiting in
				<a href="https://github.com/{p.owner}/{p.repo}/pull/{p.edits.pr}">PR #{p.edits.pr}</a>
				and aren’t on {p.main} yet: {p.edits.detail}
				{#if p.canMerge && wantsReview(p.edits.detail ?? '')}
					<a href="{base}/edits">Approval settings</a>
				{/if}
			</span>
			{#if p.canMerge}
				<form method="POST" action="{base}/edits/merge" onsubmit={inPlace}>
					<button class="button" disabled={!!sending}>Merge</button>
				</form>
			{/if}
		{:else if p.edits.state === 'edits-not-merged'}
			<span><strong>Edits not merged.</strong> {p.edits.detail}</span>
		{:else}
			<span
				><strong>Edits need a merge by hand.</strong>
				{p.edits.detail}
				{#if p.edits.pr}<a href="https://github.com/{p.owner}/{p.repo}/pull/{p.edits.pr}"
						>PR #{p.edits.pr}</a
					>{/if}</span
			>
		{/if}
	</div>
{/if}

{#if p.canEdit && b.allowed && b.pending.length}
	<div class="batch" role="status">
		<span>
			<strong>{b.pending.length} unsaved edit{b.pending.length === 1 ? '' : 's'}</strong
			>{#if b.saving}, saving now…{:else}, saved together after a quiet minute.{/if}
		</span>
		<span class="acts">
			<form method="POST" action="{base}/pending" onsubmit={inPlace}>
				<input type="hidden" name="back" value={back} />
				<button class="button" disabled={!!sending}>Save now</button>
			</form>
		</span>
	</div>
	{#if b.pending.length}
		<ul class="unsaved">
			{#each b.pending as e (e.id)}
				<li class:conflict={e.conflict}>
					<span>
						{e.label}{#if e.by}{SP}<span class="muted">by {e.by}</span>{/if}
						{#if e.conflict}<strong> — not saved: {e.conflict}.</strong>{:else}<span class="muted">
								· unsaved</span
							>{/if}
					</span>
					<form method="POST" action="{base}/pending" onsubmit={inPlace}>
						<input type="hidden" name="do" value="discard" />
						<input type="hidden" name="id" value={e.id} />
						<input type="hidden" name="back" value={back} />
						<button class="button" disabled={!!sending}>Discard</button>
					</form>
				</li>
			{/each}
		</ul>
	{/if}
{/if}

{#if read === 'done'}
	<ProjectTabs {base} {tabs}>{@render children()}</ProjectTabs>
{:else if read === 'reading'}
	<p role="status">
		Reading this repository for the first time. Its backlog, branches and documents appear here,
		usually within a minute.
	</p>
{:else}
	<p>
		This repository couldn’t be read yet, so there is nothing to show. <em>Refresh</em> tries again.
	</p>
{/if}

<style>
	.head {
		display: flex;
		justify-content: space-between;
		align-items: end;
		gap: 1rem;
		flex-wrap: wrap;
	}
	.crumb {
		margin: 0 0 0.2rem;
		font: 12px var(--mono);
	}
	.crumb a {
		text-decoration: none;
	}
	h1 {
		font-size: 36px;
	}
	.sync {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		font-size: 13px;
	}
	.error {
		color: var(--danger);
	}
	.note {
		background: var(--surface-2);
		padding: 0.5rem 0.8rem;
		border-radius: var(--radius);
		font-size: 13px;
	}
	.edits {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
		background: var(--st-review-bg);
		color: var(--st-review);
		padding: 0.55rem 0.9rem;
		border-radius: var(--radius);
		margin-top: 0.75rem;
		font-size: 13.5px;
	}
	.batch {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
		background: var(--surface-2);
		padding: 0.5rem 0.9rem;
		border-radius: var(--radius);
		margin-top: 0.75rem;
		font-size: 13.5px;
	}
	.acts {
		display: flex;
		gap: 0.5rem;
	}
	.unsaved {
		list-style: none;
		margin: 0.4rem 0 0;
		padding: 0;
		font-size: 13px;
	}
	.unsaved li {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 1rem;
		padding: 0.25rem 0.9rem;
	}
	.unsaved li.conflict {
		color: var(--danger);
	}
	@media (max-width: 760px) {
		.head {
			align-items: center;
			gap: 0.5rem;
		}
		.head h1 {
			font-size: 24px;
		}
		.crumb {
			display: none;
		}
		.sync {
			gap: 0.5rem;
			font-size: 12px;
		}
	}
	.history {
		position: relative;
	}
	.history summary {
		cursor: pointer;
		list-style: none;
	}
	.history .runs {
		position: absolute;
		right: 0;
		top: 1.75rem;
		z-index: 5;
		width: min(34rem, calc(100vw - 2rem));
		background: var(--card);
		border: 1px solid var(--line);
		border-radius: var(--radius);
		padding: 0.75rem;
		box-shadow: 0 4px 16px rgb(0 0 0 / 0.12);
	}
	.runs table {
		width: 100%;
		border-collapse: collapse;
	}
	.runs th,
	.runs td {
		text-align: left;
		padding: 0.2rem 0.4rem 0.2rem 0;
		vertical-align: top;
	}
	.runs tr.bad td {
		color: var(--danger);
	}
</style>
