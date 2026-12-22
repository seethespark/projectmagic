<script lang="ts">
	import Words from '#lib/components/Words.svelte';
	import { m } from '#lib/text.ts';
	import { ago } from '#lib/format.ts';

	let { data } = $props();
</script>

<svelte:head><title>{m.ui_ops_webhooks_operations_admin_project_magic()}</title></svelte:head>

<p class="muted">
	<a href="/admin/ops#webhooks">{m.ui_admin_operations()}</a> · {#snippet work()}<a
			href="/admin/ops/jobs?kind=webhook">{m.ui_ops_background_work()}</a
		>{/snippet}
	{#snippet signature()}<a href="/admin/ops/jobs?kind=webhook%20signature"
			>{m.ui_ops_webhook_signature()}</a
		>{/snippet}
	<Words message={m.ui_ops_webhooks_intro} parts={{ work, signature }} />
</p>
{#if data.rows.length}
	<div class="scroll">
		<table class="data">
			<thead
				><tr
					><th>{m.ui_team_when()}</th><th>{m.ui_ops_event()}</th><th>{m.ui_team_project()}</th><th
						>{m.ui_ops_outcome()}</th
					><th>{m.ui_project_took()}</th><th>{m.ui_ops_delivery()}</th></tr
				></thead
			>
			<tbody>
				{#each data.rows as d (d.id)}
					<tr>
						<td title={d.receivedAt}>{ago(d.receivedAt)}</td>
						<td>{d.event}</td>
						<td>{d.project ?? '—'}</td>
						<td>{d.outcome ?? m.ui_ops_not_recorded()}{d.detail ? `: ${d.detail}` : ''}</td>
						<td>{d.ms === null ? '—' : `${d.ms} ms`}</td>
						<td><code class="small">{d.id.slice(0, 8)}</code></td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
{:else}
	<p class="muted">{m.ui_ops_no_deliveries()}</p>
{/if}

<style>
	.scroll {
		overflow-x: auto;
	}
</style>
