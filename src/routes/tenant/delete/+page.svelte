<script lang="ts">
	import Words from '#lib/components/Words.svelte';
	import { m } from '#lib/text.ts';
	let { data, form } = $props();
</script>

<svelte:head><title>{m.ui_team_delete_team_project_magic()}</title></svelte:head>

<form method="POST" class="panel danger form">
	<h2>{m.ui_team_delete_this_team()}</h2>
	<p>
		{m.ui_team_everyone_loses_access_at_once()}
	</p>
	{#if form?.reason}<p class="flash error" role="alert">{form.reason}</p>{/if}
	<label>
		<span
			>{#snippet text()}<code>{data.slug}</code>{/snippet}<Words
				message={m.words_type_to_confirm}
				parts={{ text }}
			/></span
		>
		<input type="text" name="slug" autocomplete="off" required />
	</label>
	<button class="button danger">{m.ui_team_delete_team()}</button>
</form>
