<script lang="ts">
	import { m } from '#lib/text.ts';
	import { ago } from '#lib/format.ts';

	let { data } = $props();
	const secs = (ms: number | null) => (ms == null ? '—' : `${(ms / 1000).toFixed(1)} s`);
	const facts = (d: Record<string, unknown> | null) =>
		d
			? Object.entries(d)
					.filter(([, v]) => v !== null && v !== false && typeof v !== 'object')
					.map(([k, v]) => `${k} ${v}`)
					.join(' · ')
			: '';
</script>

<svelte:head><title>{m.ui_ops_background_work_operations_admin_project()}</title></svelte:head>

<p class="muted">
	<a href="/admin/ops#jobs">{m.ui_admin_operations()}</a> · {data.kind
		? data.outcome === 'problem'
			? m.ui_ops_jobs_intro_both({ kind: data.kind })
			: m.ui_ops_jobs_intro_kind({ kind: data.kind })
		: data.outcome === 'problem'
			? m.ui_ops_jobs_intro_problems()
			: m.ui_ops_jobs_intro()}
	{#if data.kind || data.outcome}<a href="/admin/ops/jobs">{m.ui_ops_show_everything()}</a>{/if}
</p>
{#if data.rows.length}
	<div class="scroll">
		<table class="data">
			<thead
				><tr
					><th>{m.ui_team_when()}</th><th>{m.ui_ops_kind()}</th><th>{m.ui_filter_for()}</th><th
						>{m.ui_project_started_by()}</th
					><th>{m.ui_project_took()}</th><th>{m.ui_project_result()}</th></tr
				></thead
			>
			<tbody>
				{#each data.rows as r (r.id)}
					<tr class:bad={!['ok', 'running', 'skipped'].includes(r.outcome)}>
						<td title={r.startedAt}>{ago(r.startedAt)}</td>
						<td><a href="?kind={encodeURIComponent(r.kind)}">{r.kind}</a></td>
						<td
							>{#if r.projectId}<a href="/admin/ops/project/{r.projectId}">{r.project}</a
								>{:else}{r.tenant ?? '—'}{/if}</td
						>
						<td>{r.trigger ?? '—'}</td>
						<td>{secs(r.ms)}</td>
						<td class="msg"
							><b>{r.outcome}</b>{r.error ? `: ${r.error}` : ''}
							{#if facts(r.detail)}<br /><span class="muted small">{facts(r.detail)}</span>{/if}</td
						>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
{:else}
	<p class="muted">{m.ui_ops_nothing_recorded()}</p>
{/if}

<style>
	.scroll {
		overflow-x: auto;
	}
	.msg {
		overflow-wrap: anywhere;
		min-width: 16rem;
	}
	tr.bad b {
		color: var(--danger);
	}
</style>
