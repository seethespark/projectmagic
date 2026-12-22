<script lang="ts">
	import Words from '#lib/components/Words.svelte';
	import { locale, m } from '#lib/text.ts';
	import { formatId } from '#lib/core/ids.ts';
	import { formatMoney } from '#lib/core/plans.ts';

	let { data, form } = $props();
	const current = $derived(data.tier?.id ? formatId('tier', data.tier.id) : null);
	const MESSAGES: Record<string, () => string> = {
		complete: m.billing_result_complete,
		abandoned: m.billing_result_abandoned,
		open: m.billing_result_open,
		unknown: m.billing_result_unknown
	};
	const STATUS: Record<string, () => string> = {
		active: m.billing_status_active,
		past_due: m.billing_status_past_due,
		cancelled: m.billing_status_cancelled,
		incomplete: m.billing_status_incomplete
	};
	const active = $derived(
		data.subscriptions.find((s) => s.status === 'active' || s.status === 'past_due')
	);
</script>

<svelte:head><title>{m.ui_team_plan_billing_project_magic()}</title></svelte:head>

{#if data.result}<p class="flash" role="status">{MESSAGES[data.result]?.()}</p>{/if}
{#if form?.done}<p class="flash" role="status">{form.done}</p>{/if}
{#if form?.reason}<p class="flash error" role="alert">{form.reason}</p>{/if}

<section class="panel">
	<h2>{m.billing_your_plan_is({ plan: data.tier?.name ?? m.words_none() })}</h2>
	{#if data.overridden}<p class="muted small">
			{m.ui_team_set_by_the_people_who()}
		</p>{/if}
	<table class="data">
		<thead
			><tr><th>{m.ui_team_limit()}</th><th>{m.ui_team_used()}</th><th>{m.ui_team_allowed()}</th></tr
			></thead
		>
		<tbody>
			{#each data.limits as l (l.quota)}
				<tr>
					<td>{l.label}</td>
					<td
						>{l.used.toLocaleString()}
						{#if l.level === 'warn'}<span class="pill pending">{m.ui_team_nearly_there()}</span
							>{:else if l.level === 'over'}<span class="pill suspended"
								>{m.ui_team_at_the_limit()}</span
							>{/if}</td
					>
					<td>{l.limit === null ? m.words_unlimited() : l.limit.toLocaleString()}</td>
				</tr>
			{/each}
		</tbody>
	</table>
	<p class="muted small">
		{#snippet state()}<b>{data.ai ? m.billing_included() : m.billing_not_included()}</b>{/snippet}
		<Words message={m.billing_ai} parts={{ state }} />
	</p>
</section>

{#if data.subscriptions.length}
	<section>
		<h2>{m.ui_team_subscription()}</h2>
		<table class="data">
			<tbody>
				{#each data.subscriptions as s (s.id)}
					<tr>
						<td
							><b>{s.tierName}</b>
							{#if s.amountMinor !== null}<span class="muted small"
									>{(s.interval === 'year' ? m.billing_price_per_year : m.billing_price_per_month)({
										price: formatMoney(s.amountMinor, s.currency ?? 'GBP')
									})}</span
								>{/if}</td
						>
						<td
							><span
								class="pill {s.status === 'active'
									? 'active'
									: s.status === 'past_due'
										? 'pending'
										: ''}">{STATUS[s.status]?.() ?? s.status}</span
							></td
						>
						<td class="muted">
							{#if s.currentPeriodEnd}
								{(s.cancelAtPeriodEnd || s.status === 'cancelled'
									? m.billing_ends
									: m.billing_renews)({
									date: new Date(s.currentPeriodEnd).toLocaleDateString(locale())
								})}
							{/if}
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
		{#if active && !active.cancelAtPeriodEnd}
			<form method="POST" action="?/cancel">
				<button class="button danger">{m.ui_team_cancel_at_the_end_of()}</button>
			</form>
		{/if}
	</section>
{/if}

<section>
	<h2>{m.ui_team_change_plan()}</h2>
	{#if !data.billing}
		<p class="muted">
			{m.ui_team_billing_is_not_set_up()}
		</p>
	{:else if data.forSale.length}
		<p class="muted small">
			{m.ui_team_this_is_a_test_billing()}
		</p>
		<div class="plans">
			{#each data.forSale as t (t.id)}
				<form method="POST" action="?/subscribe" class="panel">
					<input type="hidden" name="tier" value={t.id} />
					<h3>{t.name}</h3>
					{#each t.prices as p (p.interval)}
						<label class="check">
							<input
								type="radio"
								name="interval"
								value={p.interval}
								checked={p.interval === 'month'}
							/>
							{(p.interval === 'year' ? m.billing_price_per_year : m.billing_price_per_month)({
								price: formatMoney(p.amountMinor, p.currency)
							})}
						</label>
					{/each}
					<button class="button primary" disabled={current === t.id}>
						{current === t.id ? m.billing_current_plan() : m.billing_choose()}
					</button>
				</form>
			{/each}
		</div>
	{:else}
		<p class="muted">{m.ui_team_no_paid_plans_are_on()}</p>
	{/if}
</section>

<style>
	.plans {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr));
		gap: 0.75rem;
	}
</style>
