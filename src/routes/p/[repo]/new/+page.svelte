<script lang="ts">
	import ItemNew from '#lib/components/project/ItemNew.svelte';
	import TaskNew from '#lib/components/project/TaskNew.svelte';

	let { data, form } = $props();
</script>

{#if data.task}
	<TaskNew {form} />
{:else}
	<ItemNew {data} {form} />
{/if}
