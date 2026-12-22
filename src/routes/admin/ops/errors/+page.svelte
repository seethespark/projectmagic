<script lang="ts">
	import { m } from '#lib/text.ts';
	import { ago } from '#lib/format.ts';

	let { data } = $props();
</script>

<svelte:head><title>{m.ui_ops_errors_operations_admin_project_magic()}</title></svelte:head>

<p class="muted">
	<a href="/admin/ops#errors">{m.ui_admin_operations()}</a> · {m.ui_ops_errors_intro()}
</p>
{#if data.groups.length}
	<div class="scroll">
		<table class="data">
			<thead
				><tr
					><th>{m.ui_ops_error()}</th><th>{m.ui_item_where()}</th><th>{m.ui_ops_times()}</th><th
						>{m.ui_ops_first()}</th
					><th>{m.ui_ops_last()}</th><th></th></tr
				></thead
			>
			<tbody>
				{#each data.groups as g (g.fingerprint)}
					<tr class:resolved={!!g.resolvedAt}>
						<td class="msg"
							><a href="/admin/ops/errors/{encodeURIComponent(g.fingerprint)}"
								>{g.message.slice(0, 160)}</a
							></td
						>
						<td><span class="pill">{g.source}</span> <code>{g.route ?? '—'}</code></td>
						<td>{g.occurrences}</td>
						<td title={g.firstSeen}>{ago(g.firstSeen)}</td>
						<td title={g.lastSeen}>{ago(g.lastSeen)}</td>
						<td
							>{#if g.resolvedAt}<span class="pill active">{m.ui_ops_resolved()}</span>{/if}</td
						>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
{:else}
	<p class="muted">{m.ui_ops_no_errors_recorded()}</p>
{/if}

<style>
	.scroll {
		overflow-x: auto;
	}
	.msg {
		overflow-wrap: anywhere;
		min-width: 14rem;
	}
	tr.resolved td {
		color: var(--text-3);
	}
</style>
