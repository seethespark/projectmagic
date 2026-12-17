<script lang="ts">
	import Plan from '#lib/components/project/Plan.svelte';

	let { data, form } = $props();
</script>

<Plan {data} {form} />
