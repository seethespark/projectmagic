<script lang="ts">
	import { m } from '#lib/text.ts';
	import ProjectTabs from '#lib/components/ProjectTabs.svelte';
	import { ago } from '#lib/format.ts';

	let { children, data } = $props();
	const p = $derived(data.project);
	const tabs = $derived([
		{ href: p.base, label: m.project_list(), count: p.counts.items },
		{ href: `${p.base}/board`, label: m.project_board() },
		{ href: `${p.base}/plan`, label: m.project_plan() },
		{ href: `${p.base}/done`, label: m.project_done(), count: p.counts.done }
	]);
</script>

<div class="head">
	<div>
		<p class="crumb muted">
			<a href="/demo">{m.ui_shell_overview()}</a> / <a href={p.github}>{p.owner}/{p.repo}</a>
		</p>
		<h1>{p.name}</h1>
	</div>
	<span class="muted small">{m.ui_demo_synced({ when: ago(p.lastSyncAt) })}</span>
</div>

<ProjectTabs base={p.base} {tabs}>{@render children()}</ProjectTabs>

<style>
	.head {
		display: flex;
		justify-content: space-between;
		align-items: end;
		gap: 0.5rem 1rem;
		flex-wrap: wrap;
	}
	.crumb {
		margin: 0 0 0.2rem;
		font: 12px var(--mono);
	}
	.crumb a {
		text-decoration: none;
	}
	h1 {
		font-size: 36px;
	}
	@media (max-width: 760px) {
		h1 {
			font-size: 24px;
		}
	}
</style>
