<script lang="ts">
	import { m } from '#lib/text.ts';
	import Words from '#lib/components/Words.svelte';
	import { page } from '$app/state';
	import WeekBars from '#lib/components/WeekBars.svelte';
	import { duration } from '#lib/format.ts';

	let { data } = $props();
	const repo = $derived(page.params.repo!);
	const rate = (r: { count: number; of: number; rate: number | null }) =>
		r.rate === null
			? m.project_rate_count({ count: r.count, of: r.of })
			: m.project_rate_percent({ percent: Math.round(r.rate * 100), count: r.count, of: r.of });
	/** A chart with no bars says nothing (PM79). */
	const any = (points: { value: number }[]) => points.some((p) => p.value);
	// Names from the files and GitHub: the same in every language.
	const RAISED = 'Raised:';
	const BUG_PRODUCTION = 'Bug: production';
</script>

{#snippet deploysName()}<strong>{m.ui_project_deploys_lead_time_and_failures()}</strong>{/snippet}
{#snippet throughputName()}<strong>{m.ui_project_throughput()}</strong>{/snippet}
{#snippet ciName()}<strong>{m.ui_project_mains_ci()}</strong>{/snippet}
{#snippet branchName()}<code>{page.data.project.main}</code>{/snippet}
{#snippet raisedName()}<code>{RAISED}</code>{/snippet}
{#snippet bugName()}<code>{BUG_PRODUCTION}</code>{/snippet}
{#snippet days(n: number | null)}<strong
		>{n === null ? '—' : m.project_days_value({ days: Math.round(n * 10) / 10 })}</strong
	>{/snippet}
{#snippet leadValue()}{@render days(data.leadDays)}{/snippet}
{#snippet cycleValue()}{@render days(data.cycleDays)}{/snippet}

<svelte:head
	><title>{m.project_delivery_title({ project: page.data.project.name })}</title></svelte:head
>

<p class="muted small">
	{m.ui_project_how_this_project_moves_against()}
</p>

{#if data.nothing}
	<section class="panel">
		<h2>{m.ui_project_nothing_to_measure_yet()}</h2>
		<p>{m.ui_project_these_figures_fill_in_by()}</p>
		<ul>
			<li><Words message={m.project_after_deploys} parts={{ deploys: deploysName }} /></li>
			<li><Words message={m.project_after_throughput} parts={{ throughput: throughputName }} /></li>
			<li><Words message={m.project_after_ci} parts={{ ci: ciName, branch: branchName }} /></li>
		</ul>
		<p class="muted small">{m.ui_project_they_are_read_each_time()}</p>
	</section>
{:else}
	<section id="deploys">
		<h2>{m.ui_project_deploys_2()}</h2>
		<p>
			<strong>{data.deploysThisWeek}</strong>
			{m.project_deploys_week()}
			<a href={data.githubDeployments}
				>{m.project_production_deploys({ count: data.realDeploys })}</a
			>
			{m.project_in_120_days()}{#if data.editDeploysLeftOut}
				<span class="muted">
					{m.project_edits_left_out({ count: data.editDeploysLeftOut })}</span
				>{/if}
		</p>
		{#if any(data.deploysPerWeek)}<WeekBars
				points={data.deploysPerWeek}
				label={m.ui_project_production_deploys()}
			/>{/if}
	</section>

	<section id="lead">
		<h2>{m.ui_project_lead_time_for_changes()}</h2>
		<p>
			<strong>{duration(data.leadTimeHours)}</strong>
			{m.project_lead_median()}
		</p>
		{#if data.leadTimes.length}
			<ul class="evidence">
				{#each data.leadTimes as t (t.number)}
					<li>
						<a
							href={t.url ??
								`https://github.com/${page.data.project.owner}/${repo}/pull/${t.number}`}
							>#{t.number}</a
						>
						{t.title} <span class="muted">{duration(t.hours)}</span>
					</li>
				{/each}
			</ul>
		{/if}
	</section>

	<section id="failure">
		<h2>{m.ui_project_change_failure()}</h2>
		<p>
			<strong>{rate(data.failure)}</strong>
			{m.project_failure_over()}
		</p>
	</section>

	<section id="restore">
		<h2>{m.ui_project_time_to_restore()}</h2>
		<p>
			<strong>{duration(data.medianRestoreHours)}</strong>
			<Words message={m.project_restore_median} parts={{ raised: raisedName }} />
		</p>
		{#if data.restores.length}
			<ul class="evidence">
				{#each data.restores as r (r.number)}
					<li>
						<a
							href={r.url ??
								`https://github.com/${page.data.project.owner}/${repo}/pull/${r.number}`}
							>#{r.number}</a
						>
						{r.title}
						<span class="muted"
							>{r.hours === null ? m.project_not_deployed() : duration(r.hours)}
							{m.project_from({ branch: r.from })}</span
						>
						{#each r.behind as a (a.itemId)}
							<div class="muted small">
								{#snippet itemLink()}<a href="/p/{repo}/i/{encodeURIComponent(a.itemId)}"
										><code>{a.itemId}</code></a
									>{/snippet}
								<Words
									message={a.by ? m.project_accepted_under_rule : m.project_accepted_by_rule}
									parts={{ item: itemLink }}
									values={{ who: `@${a.by ?? ''}`, rule: a.rule }}
								/>
							</div>
						{/each}
					</li>
				{/each}
			</ul>
		{:else}
			<p class="muted small">
				<Words message={m.project_no_bug_prs} parts={{ marker: bugName }} />
			</p>
		{/if}
	</section>

	<section id="throughput">
		<h2>{m.ui_project_throughput()}</h2>
		<p class="muted small">{m.ui_project_items_shipped_a_week_weighted()}</p>
		{#if any(data.throughput)}<WeekBars
				points={data.throughput}
				label={m.ui_project_size_weighted_items_shipped()}
			/>{/if}
		<p>
			<Words message={m.project_cycle} parts={{ lead: leadValue, cycle: cycleValue }} />
			<span class="muted"> {m.project_median_shipped({ count: data.itemsTimed })}</span>
		</p>
	</section>

	<section id="queue">
		<h2>{m.ui_project_the_founder_queue()}</h2>
		{#if data.founder.length}
			<p>
				<strong>{data.founder.length}</strong>
				{m.project_waiting_person()}
			</p>
			<ul class="evidence">
				{#each data.founder as f (f.id)}
					<li>
						<a href="/p/{repo}/i/{encodeURIComponent(f.id)}"><code>{f.id}</code></a>
						{@html f.titleHtml}
						<span class="muted"
							>{f.status} · {f.days === null
								? m.project_age_unknown()
								: m.project_age_days({ days: f.days })}</span
						>
						{#if f.waitingHtml}<div class="muted small">{@html f.waitingHtml}</div>{/if}
					</li>
				{/each}
			</ul>
		{:else}
			<p class="muted">{m.ui_project_nothing_is_waiting_on_a()}</p>
		{/if}
	</section>

	<section id="health">
		<h2>{m.ui_project_mains_ci_2()}</h2>
		{#if data.health.runs || data.health.unstarted}
			<p>
				<a href={data.githubActions}>{m.project_ci_runs({ count: data.health.runs })}</a>
				{m.project_in_4_weeks()}
				{#if data.health.failRate !== null}<strong>{Math.round(data.health.failRate * 100)}%</strong
					>
					{m.project_failed()}
				{:else}
					<strong>{data.health.failed}</strong> {m.project_failed()}
				{/if}
				{#if data.health.redNow !== null}· <strong
						>{m.project_red_for({ time: duration(data.health.redNow) })}</strong
					>
				{:else if data.health.longestRed !== null}· {m.project_longest_red({
						time: duration(data.health.longestRed)
					})}{/if}
			</p>
			{#if data.health.unstarted}
				<p class="muted small">
					{m.project_unstarted({ count: data.health.unstarted })}
				</p>
			{/if}
		{:else}
			<p class="muted">{m.ui_project_no_ci_runs_on_main()}</p>
		{/if}
	</section>
{/if}

<style>
	section {
		margin-bottom: 1.6rem;
	}
	h2 {
		font: 20px var(--serif);
		margin: 0 0 0.4rem;
	}
	.small {
		font-size: 12.5px;
	}
	.panel ul {
		margin: 0;
		padding-left: 1.2rem;
	}
	.evidence {
		list-style: none;
		padding: 0;
		margin: 0.4rem 0 0;
	}
	.evidence li {
		padding: 0.25rem 0;
		border-bottom: 1px solid var(--line);
	}
</style>
