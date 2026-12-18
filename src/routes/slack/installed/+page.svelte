<script lang="ts">
	let { data } = $props();
</script>

<svelte:head><title>Slack · Project Magic</title></svelte:head>

<div class="admin">
	<h1>Slack</h1>
	<p class="flash error" role="alert">{data.reason}</p>
	<p><a href={data.back}>Back to Settings</a></p>
</div>
