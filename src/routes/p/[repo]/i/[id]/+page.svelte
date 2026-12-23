<script lang="ts">
	import BranchItem from '#lib/components/project/BranchItem.svelte';
	import Item from '#lib/components/project/Item.svelte';

	let { data } = $props();
</script>

{#if 'branchItem' in data && data.branchItem}
	<BranchItem item={data.branchItem} />
{:else}
	<Item data={data as Exclude<typeof data, { branchItem: unknown }>} />
{/if}
