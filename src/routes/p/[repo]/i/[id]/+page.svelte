<script lang="ts">
	import Item from '#lib/components/project/Item.svelte';

	let { data } = $props();
</script>

<Item {data} />
