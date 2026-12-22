<script lang="ts">
	import { m } from '#lib/text.ts';
	// What a person checks before accepting a built item (PM39): its PR's diff, CI and preview, and
	// the item's acceptance criteria. Missing facts are left out, never shown as unknown.
	import type { Evidence } from '#lib/core/evidence.ts';

	let { evidence }: { evidence: Evidence } = $props();
	const CI = {
		success: m.ui_evidence_ci_passed,
		failure: m.ui_evidence_ci_failed,
		pending: m.ui_evidence_ci_running
	} as const;
</script>

<span class="evidence small">
	{#if evidence.pr}
		<span
			>{#if evidence.pr.url}<a href={evidence.pr.url}
					>{m.ui_evidence_pr({ number: evidence.pr.number })}</a
				>{:else}{m.ui_evidence_pr({ number: evidence.pr.number })}{/if}</span
		>
		{#if evidence.additions !== undefined && evidence.files !== undefined}
			<span
				>+{evidence.additions}
				<span class="del">−{evidence.deletions}</span>
				{m.ui_evidence_files({ count: evidence.files })}</span
			>
		{/if}
		{#if evidence.ci}<span class="ci {evidence.ci}">{CI[evidence.ci]()}</span>{/if}
		{#if evidence.preview}<span><a href={evidence.preview}>{m.ui_signin_preview()}</a></span>{/if}
	{:else}
		<span class="muted">{m.ui_evidence_no_merged_pr_names_it()}</span>
	{/if}
	{#if evidence.criteria}
		<span
			>{m.ui_evidence_criteria({
				done: evidence.criteria.done,
				total: evidence.criteria.total
			})}</span
		>
	{/if}
</span>

<style>
	.evidence {
		display: inline-flex;
		flex-wrap: wrap;
		gap: 0 0.6rem;
	}
	.evidence > span:not(:last-child)::after {
		content: '·';
		margin-left: 0.6rem;
		color: var(--muted);
	}
	.del,
	.ci.failure {
		color: var(--danger);
	}
</style>
