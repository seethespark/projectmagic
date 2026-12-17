<script lang="ts">
	import Board from '#lib/components/project/Board.svelte';

	let { data } = $props();
</script>

<Board {data} />
