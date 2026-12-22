<script lang="ts">
	import { m } from '#lib/text.ts';
	import { page } from '$app/state';
	import AttentionList from '#lib/components/AttentionList.svelte';
	import { ago } from '#lib/format.ts';

	let { data } = $props();
	const p = $derived(data.p);
	const secs = (ms: number | null) => (ms == null ? '—' : `${(ms / 1000).toFixed(1)} s`);
	const back = $derived(page.url.pathname);
</script>

<svelte:head
	><title>{m.ui_ops_project_title({ project: `${p.owner}/${p.repo}` })}</title></svelte:head
>

<p class="muted">
	<a href="/admin/ops">{m.ui_admin_operations()}</a> ·
	<a href="/admin/tenants/{p.tenantId}">{p.tenant}</a>
</p>
<h2>{p.owner}/{p.repo}</h2>

<div class="stats">
	<div class="stat">
		<b>{ago(p.lastSyncAt)}</b><span class="muted">{m.ui_ops_last_good_sync()}</span>
	</div>
	<div class="stat">
		<b>{ago(p.lastWebhookAt)}</b><span class="muted">{m.ui_ops_last_webhook()}</span>
	</div>
	<div class="stat" class:bad={p.failCount > 0}>
		<b>{p.failCount}</b><span class="muted"
			>{p.failingSince
				? m.ui_ops_failures_since({ when: ago(p.failingSince) })
				: m.ui_ops_failures()}</span
		>
	</div>
	<div class="stat">
		<b>{p.held.n}</b><span class="muted"
			>{m.ui_ops_held({ claimed: p.held.claimed, conflict: p.held.conflict })}</span
		>
	</div>
</div>
{#if p.lastError}<p class="flash error">{p.lastError}</p>{/if}
{#if p.overLimit}<p class="note">{m.ui_ops_paused_over_its_tenants_plan()}</p>{/if}
{#if p.uninstalledAt}<p class="note">
		{m.ui_ops_uninstalled({ when: ago(p.uninstalledAt) })}
	</p>{/if}

<div class="actions">
	<form method="POST" action="/admin/ops?/fix">
		<input type="hidden" name="action" value="sync" /><input
			type="hidden"
			name="project"
			value={p.id}
		/>
		<input type="hidden" name="back" value={back} /><button class="button primary"
			>{m.ui_ops_sync_now()}</button
		>
	</form>
	{#if p.syncStartedAt}
		<form method="POST" action="/admin/ops?/fix">
			<input type="hidden" name="action" value="unstick" /><input
				type="hidden"
				name="project"
				value={p.id}
			/>
			<input type="hidden" name="back" value={back} /><button class="button"
				>{m.ui_ops_clear_the_running_sync_and()}</button
			>
		</form>
	{/if}
	{#if p.held.claimed}
		<form method="POST" action="/admin/ops?/fix">
			<input type="hidden" name="action" value="release" /><input
				type="hidden"
				name="project"
				value={p.id}
			/>
			<input type="hidden" name="back" value={back} /><button class="button"
				>{m.ui_ops_release_edits_being_saved()}</button
			>
		</form>
	{/if}
</div>

<AttentionList items={data.attention} empty={m.ui_ops_nothing_for_project()} />

<h2>{m.ui_ops_sync_runs()}</h2>
{#if p.runs.length}
	<div class="scroll">
		<table class="data">
			<thead
				><tr
					><th>{m.ui_team_when()}</th><th>{m.ui_ops_kind()}</th><th>{m.ui_project_started_by()}</th
					><th>{m.ui_project_took()}</th><th>{m.ui_project_result()}</th></tr
				></thead
			>
			<tbody>
				{#each p.runs as r (r.id)}
					<tr class:bad={!['ok', 'running', 'skipped'].includes(r.outcome)}>
						<td title={r.startedAt}>{ago(r.startedAt)}</td>
						<td>{r.kind}</td>
						<td>{r.trigger ?? '—'}</td>
						<td>{secs(r.ms)}</td>
						<td class="msg"
							><b>{r.outcome}</b>{r.error
								? `: ${r.error}`
								: ''}{#if r.detail?.calls !== undefined}<span class="muted small">
									· {m.ui_ops_calls({ count: Number(r.detail.calls) })}{r.detail.missedWebhook
										? ` · ${m.ui_ops_missed_webhook()}`
										: ''}</span
								>{/if}</td
						>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
{:else}
	<p class="muted">{m.ui_ops_no_runs_recorded_yet()}</p>
{/if}

<h2>{m.ui_ops_webhooks()}</h2>
{#if p.deliveries.length}
	<div class="scroll">
		<table class="data">
			<thead
				><tr
					><th>{m.ui_team_when()}</th><th>{m.ui_ops_event()}</th><th>{m.ui_ops_outcome()}</th><th
						>{m.ui_project_took()}</th
					></tr
				></thead
			>
			<tbody>
				{#each p.deliveries as d (d.id)}
					<tr>
						<td title={d.receivedAt}>{ago(d.receivedAt)}</td>
						<td>{d.event}</td>
						<td>{d.outcome ?? m.ui_ops_not_recorded()}{d.detail ? `: ${d.detail}` : ''}</td>
						<td>{d.ms === null ? '—' : `${d.ms} ms`}</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
{:else}
	<p class="muted">{m.ui_ops_no_deliveries_in_the_last_2()}</p>
{/if}

<h2>{m.ui_ops_edits()}</h2>
{#if p.edits.length}
	<div class="scroll">
		<table class="data">
			<thead
				><tr
					><th>{m.ui_team_when()}</th><th>{m.ui_team_who()}</th><th>{m.ui_project_edit()}</th><th
						>{m.ui_project_result()}</th
					></tr
				></thead
			>
			<tbody>
				{#each p.edits as e (e.at + e.item + e.op)}
					<tr class:bad={!!e.error}>
						<td title={e.at}>{ago(e.at)}</td>
						<td>{e.login ?? '—'}</td>
						<td>{e.op} {e.item}</td>
						<td class="msg"
							>{e.error
								? m.ui_ops_failed({ error: e.error })
								: e.pr
									? m.ui_evidence_pr({ number: e.pr })
									: m.ui_ops_saved()}</td
						>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
{:else}
	<p class="muted">{m.ui_ops_no_edits_made_in_project()}</p>
{/if}

<style>
	.scroll {
		overflow-x: auto;
	}
	.msg {
		overflow-wrap: anywhere;
		min-width: 14rem;
	}
	.actions {
		display: flex;
		gap: 0.5rem;
		flex-wrap: wrap;
	}
	.actions form {
		margin: 0;
	}
	.stat.bad b,
	tr.bad b,
	tr.bad td.msg {
		color: var(--danger);
	}
</style>
