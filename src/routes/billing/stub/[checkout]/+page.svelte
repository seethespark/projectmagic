<script lang="ts">
	import Words from '#lib/components/Words.svelte';
	import { m } from '#lib/text.ts';
	import { formatMoney } from '#lib/core/plans.ts';

	let { data } = $props();
</script>

<svelte:head><title>{m.ui_billing_test_payment_project_magic()}</title></svelte:head>

<div class="admin">
	<h1>{m.ui_billing_test_payment_page()}</h1>
	<p class="flash warn" role="note">
		{#snippet nothing()}<b>{m.ui_billing_no_money_is_taken()}</b>{/snippet}
		<Words message={m.billing_stub_note} parts={{ nothing }} />
	</p>
	<div class="panel">
		<p>
			{#snippet team()}<b>{data.tenant}</b>{/snippet}
			{#snippet tier()}<b>{data.tier}</b>{/snippet}
			<Words
				message={data.amountMinor === null
					? m.billing_stub_changing
					: data.interval === 'year'
						? m.billing_stub_changing_year
						: m.billing_stub_changing_month}
				values={data.amountMinor === null
					? {}
					: { price: formatMoney(data.amountMinor, data.currency ?? 'GBP') }}
				parts={{ team, tier }}
			/>
		</p>
		{#if data.open}
			<form method="POST" action="?/complete">
				<button class="button primary">{m.ui_billing_complete()}</button>
			</form>
			<form method="POST" action="?/abandon">
				<button class="button">{m.ui_billing_abandon()}</button>
			</form>
		{:else}
			<p class="muted">
				{#snippet link()}<a href="/tenant/billing">{m.ui_billing_back_to_plan_billing()}</a
					>{/snippet}
				<Words message={m.billing_stub_finished} parts={{ link }} />
			</p>
		{/if}
	</div>
</div>
