<script lang="ts">
	import Done from '#lib/components/project/Done.svelte';

	let { data } = $props();
</script>

<Done {data} />
