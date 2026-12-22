<script lang="ts">
	// The shadow logs (PM90): who changed which row, and which of its columns, but never what they held.
	import { ago } from '#lib/format.ts';
	import { m } from '#lib/text.ts';

	let { data } = $props();

	const OPS = {
		I: m.audit_op_added,
		U: m.audit_op_changed,
		D: m.audit_op_removed,
		X: m.audit_op_erased
	};
</script>

<svelte:head><title>{m.audit_changes_title()}</title></svelte:head>

<p class="muted">
	<a href="/admin/audit">{m.audit_actions_link()}</a> · {m.audit_changes_intro()}
</p>

<form method="GET" class="filters">
	<label>
		{m.audit_table()}
		<select name="table" value={data.filter.table ?? ''}>
			<option value="">{m.audit_any()}</option>
			{#each data.tables as t (t)}<option value={t}>{t}</option>{/each}
		</select>
	</label>
	<label>{m.audit_row()} <input name="row" value={data.filter.row ?? ''} size="24" /></label>
	<label>{m.audit_who()} <input name="actor" value={data.filter.actor ?? ''} size="12" /></label>
	<label>{m.audit_from()} <input type="date" name="from" value={data.filter.from ?? ''} /></label>
	<label>{m.audit_to()} <input type="date" name="to" value={data.filter.to ?? ''} /></label>
	<button class="button">{m.audit_show()}</button>
</form>

{#if data.rows === null}
	<p class="muted">{m.audit_no_logs()}</p>
{:else if data.rows.length}
	<div class="scroll">
		<table class="data">
			<thead>
				<tr>
					<th>{m.audit_when()}</th>
					<th>{m.audit_who()}</th>
					<th>{m.audit_table()}</th>
					<th>{m.audit_row()}</th>
					<th>{m.audit_change()}</th>
				</tr>
			</thead>
			<tbody>
				{#each data.rows as r (r.id)}
					<tr>
						<td class="muted" title={r.at}>{ago(r.at)}</td>
						<td>{r.actor ?? m.audit_service()}</td>
						<td><code>{r.table}</code></td>
						<td
							><a href="?table={r.table}&row={encodeURIComponent(r.row)}"><code>{r.row}</code></a
							></td
						>
						<td>
							{OPS[r.op]()}
							{#if r.columns.length}<code class="muted">{r.columns.join(', ')}</code>{/if}
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
	{#if data.older}<p><a href={data.older}>{m.audit_older()}</a></p>{/if}
{:else}
	<p class="muted">{m.audit_nothing()}</p>
{/if}

<style>
	.filters {
		display: flex;
		flex-wrap: wrap;
		gap: 0.6rem 1rem;
		align-items: end;
		margin: 1rem 0;
	}
	.filters label {
		display: flex;
		flex-direction: column;
		gap: 0.2rem;
		font-size: 12.5px;
	}
	.filters input,
	.filters select {
		border: 1px solid var(--line-strong);
		background: var(--card);
		border-radius: var(--radius);
		padding: 0.35rem 0.5rem;
		max-width: 100%;
	}
	.scroll {
		overflow-x: auto;
	}
	.scroll table {
		min-width: 42rem;
	}
</style>
