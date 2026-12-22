<script lang="ts">
	import { m } from '#lib/text.ts';
	import { formatMoney } from '#lib/core/plans.ts';

	let { data, form } = $props();
	const val = (v: number | null | undefined) =>
		v === undefined ? '' : v === null ? 'unlimited' : String(v);
	const price = (t: (typeof data.view.tiers)[number], interval: string) =>
		t.prices.find((p) => p.interval === interval && p.active);
</script>

<svelte:head><title>{m.ui_admin_tiers_prices_admin_project_magic()}</title></svelte:head>

<p class="muted">
	{m.ui_admin_tiers_their_limits_and_their()}
</p>

{#if form?.done}<p class="flash" role="status">{form.done}</p>{/if}
{#if form?.reason}<p class="flash error" role="alert">{form.reason}</p>{/if}

{#each data.view.tiers as t, i (t.id)}
	<section class="panel tier">
		<h2>
			{t.name}
			{#if t.isDefault}<span class="pill active">{m.ui_admin_default_for_new_tenants()}</span>{/if}
			{#if !t.enabled}<span class="pill suspended">{m.ui_admin_disabled()}</span>{/if}
			<span class="muted small">{m.ui_admin_tier_tenants({ count: t.tenants })}</span>
		</h2>
		<div class="row">
			<form method="POST" action="?/update" class="inline">
				<input type="hidden" name="tier" value={t.id} />
				<input
					type="text"
					name="name"
					value={t.name}
					aria-label={m.ui_welcome_name()}
					required
					maxlength="40"
				/>
				<label class="check"
					><input type="checkbox" name="enabled" checked={t.enabled} />
					{m.ui_admin_can_be_chosen()}</label
				>
				<button class="button">{m.ui_team_save()}</button>
			</form>
			<form method="POST" action="?/move" class="inline">
				<input type="hidden" name="tier" value={t.id} />
				<button
					class="button"
					name="dir"
					value="up"
					disabled={i === 0}
					aria-label={m.ui_admin_move_up()}>↑</button
				>
				<button
					class="button"
					name="dir"
					value="down"
					disabled={i === data.view.tiers.length - 1}
					aria-label={m.ui_admin_move_down()}>↓</button
				>
			</form>
		</div>

		<form method="POST" action="?/quota" class="form">
			<input type="hidden" name="tier" value={t.id} />
			<div class="grid">
				{#each data.quotas as q (q.key)}
					<label>
						<span>{q.label}</span>
						<input
							type="text"
							name={q.key}
							value={val(t.quotas[q.key as keyof typeof t.quotas])}
							placeholder={m.ui_admin_inherit()}
						/>
					</label>
				{/each}
			</div>
			<span class="muted small">{m.ui_admin_a_number_unlimited_or_blank()}</span>
			<button class="button">{m.ui_admin_save_limits()}</button>
		</form>

		<form method="POST" action="?/price" class="form">
			<input type="hidden" name="tier" value={t.id} />
			<div class="grid">
				<label
					><span>{m.ui_admin_monthly_price()}</span><input
						type="text"
						name="month"
						value={price(t, 'month') ? (price(t, 'month')!.amountMinor / 100).toFixed(2) : ''}
						placeholder={m.ui_admin_not_for_sale()}
					/></label
				>
				<label
					><span>{m.ui_admin_yearly_price()}</span><input
						type="text"
						name="year"
						value={price(t, 'year') ? (price(t, 'year')!.amountMinor / 100).toFixed(2) : ''}
						placeholder={m.ui_admin_not_for_sale()}
					/></label
				>
			</div>
			<span class="muted small">
				{m.ui_admin_off_sale()}
				{#if price(t, 'month')}{m.ui_admin_now_a_month({
						price: formatMoney(price(t, 'month')!.amountMinor, price(t, 'month')!.currency)
					})}{/if}
			</span>
			<button class="button">{m.ui_admin_save_prices()}</button>
		</form>
	</section>
{/each}

<form method="POST" action="?/create" class="panel form">
	<h2>{m.ui_admin_add_a_tier()}</h2>
	<label
		><span>{m.ui_welcome_name()}</span><input
			type="text"
			name="name"
			required
			maxlength="40"
		/></label
	>
	<span class="muted small">{m.ui_admin_it_is_added_at_the()}</span>
	<button class="button primary">{m.ui_admin_add_tier()}</button>
</form>

<section>
	<h2>{m.ui_admin_features()}</h2>
	{#each data.view.flags as f (f.key)}
		<form method="POST" action="?/flag" class="panel form">
			<input type="hidden" name="flag" value={f.key} />
			<b>{f.label}</b>
			<label class="check"
				><input type="checkbox" name="enabled" checked={f.enabled} />
				{m.ui_admin_switched_on()}</label
			>
			<label>
				<span>{m.ui_admin_included_from_tier()}</span>
				<select name="min">
					<option value="" selected={f.minTierId === null}>{m.ui_admin_every_tier()}</option>
					{#each data.view.tiers as t (t.id)}
						<option value={t.id} selected={f.minTierId === t.id}
							>{m.ui_admin_tier_and_above({ tier: t.name })}</option
						>
					{/each}
				</select>
			</label>
			<button class="button">{m.ui_team_save()}</button>
		</form>
	{/each}
</section>

<style>
	.tier h2 {
		display: flex;
		gap: 0.6rem;
		align-items: baseline;
		flex-wrap: wrap;
	}
	.row {
		display: flex;
		gap: 1rem;
		flex-wrap: wrap;
	}
	.inline {
		display: flex;
		gap: 0.5rem;
		align-items: center;
	}
	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(10rem, 1fr));
		gap: 0.6rem;
		width: 100%;
	}
	.tier .form {
		max-width: none;
	}
</style>
