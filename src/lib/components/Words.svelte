<script lang="ts">
	// One message from the catalogue with markup in it: `{name}` in the message renders the snippet `name`.
	// `<Words message={m.hello} parts={{ who }} />`
	import type { Snippet } from 'svelte';
	import { splitSlots } from '#lib/core/words.ts';

	let {
		message,
		parts,
		values = {}
	}: {
		// Each message has its own inputs, so no one type fits them all.
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		message: (inputs: any) => string;
		parts: Record<string, Snippet>;
		values?: Record<string, unknown>;
	} = $props();

	const pieces = $derived(splitSlots(message, Object.keys(parts), values));
</script>

{#each pieces as piece, i (i)}{#if piece.slot}{@render parts[
			piece.slot
		]()}{:else}{piece.text}{/if}{/each}
