<script lang="ts">
	import ItemEdit from '#lib/components/project/ItemEdit.svelte';
	import TaskEdit from '#lib/components/project/TaskEdit.svelte';
	import { page } from '$app/state';

	let { data, form } = $props();
</script>

{#if data.task}
	{#key page.params.id}<TaskEdit task={data.task} {form} />{/key}
{:else}
	<ItemEdit data={data as Exclude<typeof data, { task: object }>} {form} />
{/if}
