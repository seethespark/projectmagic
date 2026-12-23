<script lang="ts">
	import { m } from '#lib/text.ts';
	import Words from '#lib/components/Words.svelte';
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
	// List and Board show the same branch (PM37), so moving between them keeps it.
	const branch = $derived(page.url.searchParams.get('branch'));
	const onBranch = $derived(branch ? `?branch=${encodeURIComponent(branch)}` : '');
	const tabs = $derived([
		{ href: `${base}${onBranch}`, label: m.project_list(), count: p.counts.items },
		{ href: `${base}/board${onBranch}`, label: m.project_board() },
		{
			href: `${base}/epics`,
			label: m.project_epics(),
			count: p.counts.epics,
			hide: !p.counts.epics
		},
		{ href: `${base}/plan`, label: m.project_plan(), hide: !p.hasPlan },
		{ href: `${base}/done`, label: m.project_done(), count: p.counts.done },
		{ href: `${base}/delivery`, label: m.project_delivery() },
		{ href: `${base}/branches`, label: m.project_branches(), count: p.counts.branches },
		{ href: `${base}/docs`, label: m.project_docs_tab() }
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

{#snippet prLink()}<a href="https://github.com/{p.owner}/{p.repo}/pull/{p.edits?.pr}"
		>{m.project_pr({ number: String(p.edits?.pr) })}</a
	>{/snippet}
{#snippet refreshWord()}<em>{m.ui_project_refresh()}</em>{/snippet}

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
				>{p.lastSyncAt ? m.project_synced({ when: ago(p.lastSyncAt) }) : m.project_not_synced()}{p
					.sync.syncing
					? m.project_syncing_now()
					: ''}</summary
			>
			<div class="runs small">
				<p class="muted">
					{m.project_last_webhook({ when: ago(p.sync.lastWebhookAt) })}
				</p>
				{#if p.sync.runs.length}
					<table>
						<thead
							><tr
								><th>{m.ui_team_when()}</th><th>{m.ui_project_started_by()}</th><th
									>{m.ui_project_took()}</th
								><th>{m.ui_project_result()}</th></tr
							></thead
						>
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
					<p class="muted">{m.ui_project_no_sync_runs_recorded_yet()}</p>
				{/if}
			</div>
		</details>
		<form method="POST" action="{base}/sync" onsubmit={inPlace}>
			<button class="button" disabled={!!sending}
				>{sending === `${base}/sync` ? m.project_refreshing() : m.ui_project_refresh()}</button
			>
		</form>
	</div>
</div>
{#if p.syncFailure}<p class="error" role="alert">{p.syncFailure}</p>{/if}
{#if page.url.searchParams.get('lag')}<p class="note" role="status">
		{m.ui_project_saved_on_github_this_page()}
	</p>{/if}
{#each p.sync.held as h (h.login)}
	<p class="note" role="status">
		{m.project_edits_held({ n: h.n, login: h.login })}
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
				<Words
					message={m.project_edits_waiting}
					parts={{ pr: prLink }}
					values={{ main: p.main, detail: p.edits.detail ?? '' }}
				/>
				{#if p.canMerge && wantsReview(p.edits.detail ?? '')}
					<a href="{base}/edits">{m.ui_project_approval_settings()}</a>
				{/if}
			</span>
			{#if p.canMerge}
				<form method="POST" action="{base}/edits/merge" onsubmit={inPlace}>
					<button class="button" disabled={!!sending}>{m.ui_project_merge()}</button>
				</form>
			{/if}
		{:else if p.edits.state === 'edits-not-merged'}
			<span><strong>{m.ui_project_edits_not_merged()}</strong> {p.edits.detail}</span>
		{:else}
			<span
				><strong>{m.ui_project_edits_need_a_merge_by()}</strong>
				{p.edits.detail}
				{#if p.edits.pr}<a href="https://github.com/{p.owner}/{p.repo}/pull/{p.edits.pr}"
						>{m.project_pr({ number: String(p.edits.pr) })}</a
					>{/if}</span
			>
		{/if}
	</div>
{/if}

{#if p.canEdit && b.allowed && b.pending.length}
	<div class="batch" role="status">
		<span>
			<strong>{m.project_unsaved_edits({ count: b.pending.length })}</strong
			>{#if b.saving}{m.ui_project_saving_now()}{:else}{m.ui_project_saved_together_after_a_quiet()}{/if}
		</span>
		<span class="acts">
			<form method="POST" action="{base}/pending" onsubmit={inPlace}>
				<input type="hidden" name="back" value={back} />
				<button class="button" disabled={!!sending}>{m.ui_project_save_now()}</button>
			</form>
		</span>
	</div>
	{#if b.pending.length}
		<ul class="unsaved">
			{#each b.pending as e (e.id)}
				<li class:conflict={e.conflict}>
					<span>
						{e.label}{#if e.by}{SP}<span class="muted">{m.project_by({ name: e.by })}</span>{/if}
						{#if e.conflict}<strong>{m.project_not_saved({ why: e.conflict })}</strong>{:else}<span
								class="muted"
							>
								{m.ui_project_unsaved()}</span
							>{/if}
					</span>
					<form method="POST" action="{base}/pending" onsubmit={inPlace}>
						<input type="hidden" name="do" value="discard" />
						<input type="hidden" name="id" value={e.id} />
						<input type="hidden" name="back" value={back} />
						<button class="button" disabled={!!sending}>{m.ui_project_discard()}</button>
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
		{m.ui_project_reading_this_repository_for_the()}
	</p>
{:else}
	<p>
		<Words message={m.project_not_read} parts={{ refresh: refreshWord }} />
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
