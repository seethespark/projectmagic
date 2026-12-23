<script lang="ts">
	// Which branch's files List and Board show (PM37). The choice is in the address, not remembered.
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { shownUrl } from '#lib/address.ts';
	import { m } from '#lib/text.ts';
	import type { Switcher } from '#lib/server/branch-view.ts';

	let { switcher }: { switcher: Switcher } = $props();
	const current = $derived(switcher.current);

	function choose(name: string) {
		const u = shownUrl(page);
		if (name) u.searchParams.set('branch', name);
		else u.searchParams.delete('branch');
		void goto(u.pathname + u.search);
	}
</script>

{#if switcher.branches.length || switcher.gone}
	<div class="switcher" class:on={current}>
		<label
			>{m.branch_label()}
			<select value={current?.name ?? ''} onchange={(e) => choose(e.currentTarget.value)}>
				<option value="">{page.data.project.main}</option>
				{#each switcher.branches as b (b)}<option value={b}>{b}</option>{/each}
			</select>
		</label>
		{#if current}
			<span role="status"
				>{m.branch_showing({
					branch: current.name,
					ahead: current.ahead,
					behind: current.behind
				})}</span
			>
			{#if current.pr}<a href={current.pr.url}
					>{m.branch_pull_request({ number: current.pr.number })}</a
				>{/if}
		{:else if switcher.gone}
			<span role="status">{m.branch_gone({ branch: switcher.gone })}</span>
		{/if}
	</div>
{/if}

<style>
	.switcher {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.4rem 0.9rem;
		font-size: 13px;
		color: var(--text-2);
		margin-bottom: 0.75rem;
	}
	.switcher.on {
		background: var(--warn-bg);
		border-radius: var(--radius);
		padding: 0.5rem 0.75rem;
	}
	label {
		display: flex;
		gap: 0.4rem;
		align-items: center;
	}
	select {
		max-width: 60vw;
	}
</style>
