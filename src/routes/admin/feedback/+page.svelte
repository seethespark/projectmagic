<script lang="ts">
	import { m } from '#lib/text.ts';
	import { ago } from '#lib/format.ts';
	import { SCORES } from '#lib/core/feedback.ts';

	let { data } = $props();
</script>

<svelte:head><title>{m.ui_admin_feedback_admin_project_magic()}</title></svelte:head>

<p class="muted">
	{m.ui_admin_from_the_button()}
	{#if data.average !== null}{m.ui_admin_average({
			average: data.average.toFixed(1),
			count: data.scored
		})}{/if}
</p>

{#if data.rows.length}
	<table class="data">
		<thead
			><tr
				><th>{m.ui_team_when()}</th><th>{m.ui_team_who()}</th><th>{m.ui_admin_score()}</th><th
					>{m.ui_item_comment_button()}</th
				><th>{m.ui_admin_page()}</th></tr
			></thead
		>
		<tbody>
			{#each data.rows as r (r.id)}
				<tr>
					<td class="muted" title={r.at}>{ago(r.at, Date.now())}</td>
					<td
						>{r.who}{#if r.tenant}<span class="muted"> · {r.tenant}</span>{/if}</td
					>
					<td title={SCORES.find((s) => s.value === r.score)?.label}>{r.score ?? ''}</td>
					<td>{r.comment}</td>
					<td class="muted"><code>{r.page}</code></td>
				</tr>
			{/each}
		</tbody>
	</table>
{:else}
	<p class="muted">{m.ui_team_nothing_yet()}</p>
{/if}
