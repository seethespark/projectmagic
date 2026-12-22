<script lang="ts">
	import { m } from '#lib/text.ts';
	let { data } = $props();
</script>

<svelte:head><title>{m.ui_slack_slack_project_magic()}</title></svelte:head>

<div class="admin">
	<h1>{m.ui_settings_slack()}</h1>
	<p class="flash error" role="alert">{data.reason}</p>
	<p><a href={data.back}>{m.ui_slack_back_to_settings()}</a></p>
</div>
