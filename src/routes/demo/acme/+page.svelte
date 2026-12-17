<script lang="ts">
	import List from '#lib/components/project/List.svelte';

	let { data } = $props();
</script>

<List {data} />
