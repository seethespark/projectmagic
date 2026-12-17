<script lang="ts">
	import Overview from '#lib/components/Overview.svelte';

	let { data } = $props();
</script>

<Overview {data} />
