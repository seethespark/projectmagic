<script lang="ts">
	import Plan from '#lib/components/project/Plan.svelte';

	let { data } = $props();
</script>

<Plan {data} />
