<script lang="ts">
	import Words from '#lib/components/Words.svelte';
	import { m } from '#lib/text.ts';
	import AttentionList from '#lib/components/AttentionList.svelte';
	import { ago } from '#lib/format.ts';

	let { data, form } = $props();
	const t = $derived(data.tenant);
</script>

<svelte:head><title>{m.ui_admin_tenant_title({ tenant: t.name })}</title></svelte:head>

<p><a href="/admin/tenants">{m.ui_admin_tenants_2()}</a></p>
<h2>
	{t.name} <code class="muted">{t.slug}</code> <span class="pill {t.status}">{t.status}</span>
</h2>
{#if t.statusReason}<p class="muted">{m.ui_admin_status_reason({ reason: t.statusReason })}</p>{/if}

<div class="stats">
	<div class="stat"><b>{t.members}</b><span class="muted">{m.ui_team_members()}</span></div>
	<div class="stat">
		<b>{t.installations}</b><span class="muted">{m.ui_team_github_accounts()}</span>
	</div>
	<div class="stat"><b>{t.projects}</b><span class="muted">{m.ui_team_projects()}</span></div>
</div>
<p class="muted small">
	{m.ui_admin_created_counts_only({ when: ago(t.createdAt, Date.now()) })}
</p>

{#if form?.done}<p class="flash" role="status">{form.done}</p>{/if}
{#if form?.reason}<p class="flash error" role="alert">{form.reason}</p>{/if}

<section class="panel">
	<h2>{m.ui_admin_actions()}</h2>
	{#if t.status === 'pending'}
		<form method="POST" action="?/move">
			<input type="hidden" name="action" value="approve" /><button class="button primary"
				>{m.ui_admin_approve()}</button
			>
		</form>
	{/if}
	{#if t.status === 'suspended'}
		<form method="POST" action="?/move">
			<input type="hidden" name="action" value="restore" /><button class="button primary"
				>{m.ui_admin_unsuspend()}</button
			>
		</form>
	{/if}
	{#if t.status === 'active'}
		<form method="POST" action="?/move" class="form">
			<input type="hidden" name="action" value="suspend" />
			<label
				><span>{m.ui_admin_reason_shown_to_the_tenants()}</span><input
					type="text"
					name="reason"
					required
				/></label
			>
			<button class="button danger">{m.ui_admin_suspend()}</button>
		</form>
	{/if}
	{#if t.status === 'deleted'}
		<p class="muted">
			{m.ui_admin_deleted_purged({
				when: t.deletedAt ? ago(t.deletedAt, Date.now()) : ''
			})}
		</p>
		<form method="POST" action="?/move">
			<input type="hidden" name="action" value="undelete" /><button class="button primary"
				>{m.ui_admin_restore_it()}</button
			>
		</form>
	{:else}
		<form method="POST" action="?/move" class="form">
			<input type="hidden" name="action" value="delete" />
			<label
				><span
					>{#snippet address()}<code>{t.slug}</code>{/snippet}<Words
						message={m.ui_admin_type_to_delete}
						parts={{ address }}
					/></span
				><input type="text" name="slug" autocomplete="off" /></label
			>
			<button class="button danger">{m.ui_admin_delete_tenant()}</button>
		</form>
	{/if}
</section>

{#if t.status !== 'deleted'}
	<form method="POST" action="?/support" class="panel form">
		<h2>{m.ui_admin_open_as_support()}</h2>
		<p class="muted small">
			{m.ui_admin_a_read_only_view_of()}
		</p>
		<label
			><span>{m.ui_admin_reason()}</span><input
				type="text"
				name="reason"
				required
				minlength="5"
			/></label
		>
		<button class="button">{m.ui_admin_open_as_support()}</button>
	</form>
{/if}

<section class="panel">
	<h2>{m.ui_team_health()}</h2>
	<AttentionList items={data.attention} empty={m.ui_admin_nothing_needs_attention()} />
</section>

<section class="panel">
	<h2>{m.ui_admin_plan({ tier: data.plan.tier ?? m.ui_admin_no_tier() })}</h2>
	<table class="data">
		<tbody>
			{#each data.plan.limits as l (l.key)}
				<tr>
					<td>{l.label}</td>
					<td
						>{m.ui_admin_used_of({
							used: l.used.toLocaleString(),
							limit: l.limit === null ? m.ui_admin_unlimited() : l.limit.toLocaleString()
						})}</td
					>
				</tr>
			{/each}
			{#each data.plan.flags as f (f.key)}
				<tr><td>{f.key}</td><td>{f.on ? m.ui_admin_on() : m.ui_admin_off()}</td></tr>
			{/each}
		</tbody>
	</table>

	<form method="POST" action="?/tier" class="form">
		<label>
			<span>{m.ui_admin_put_on_a_tier_without()}</span>
			<select name="tier">
				<option value="" selected={data.overrides.tierOverrideId === null}
					>{m.ui_admin_none_use_the_tier_it()}</option
				>
				{#each data.tiers as t (t.id)}
					<option value={t.id} selected={data.overrides.tierOverrideId === t.id}>{t.name}</option>
				{/each}
			</select>
		</label>
		<button class="button">{m.ui_team_save()}</button>
	</form>

	<form method="POST" action="?/quota" class="form">
		<h3>{m.ui_admin_override_a_limit()}</h3>
		<label>
			<span>{m.ui_team_limit()}</span>
			<select name="quota">
				{#each data.plan.limits as l (l.key)}<option value={l.key}>{l.label}</option>{/each}
			</select>
		</label>
		<label
			><span>{m.ui_admin_value_a_number_unlimited_or()}</span><input
				type="text"
				name="value"
				required
			/></label
		>
		<label><span>{m.ui_admin_reason()}</span><input type="text" name="reason" /></label>
		<label><span>{m.ui_admin_expires_optional()}</span><input type="date" name="expires" /></label>
		<button class="button">{m.ui_admin_save_override()}</button>
	</form>
	{#if data.overrides.quotas.length}
		<ul class="small">
			{#each data.overrides.quotas as o (o.quota)}
				<li>
					<code>{o.quota}</code> = {o.value === null ? m.ui_admin_unlimited() : o.value}: {o.reason}{o.expiresAt
						? m.ui_admin_until({ date: o.expiresAt.slice(0, 10) })
						: ''}
				</li>
			{/each}
		</ul>
	{/if}

	{#each data.flagKeys as f (f.key)}
		<form method="POST" action="?/flag" class="form">
			<h3>{f.label}</h3>
			<input type="hidden" name="flag" value={f.key} />
			<label>
				<span>{m.ui_admin_override()}</span>
				<select name="state">
					<option value="remove">{m.ui_admin_none_follow_the_plan()}</option>
					<option value="on">{m.ui_admin_force_on()}</option>
					<option value="off">{m.ui_admin_force_off()}</option>
				</select>
			</label>
			<label><span>{m.ui_admin_reason()}</span><input type="text" name="reason" /></label>
			<label><span>{m.ui_admin_expires_optional()}</span><input type="date" name="expires" /></label
			>
			<button class="button">{m.ui_team_save()}</button>
		</form>
	{/each}
	{#if data.overrides.flags.length}
		<ul class="small">
			{#each data.overrides.flags as o (o.flag)}
				<li>
					<code>{o.flag}</code>
					{o.on ? m.ui_admin_forced_on() : m.ui_admin_forced_off()}
					{o.reason}{o.expiresAt ? m.ui_admin_until({ date: o.expiresAt.slice(0, 10) }) : ''}
				</li>
			{/each}
		</ul>
	{/if}
</section>

<section>
	<h2>{m.ui_admin_tab_audit()}</h2>
	{#if data.audit.length}
		<table class="data">
			<tbody>
				{#each data.audit as a (a.id)}
					<tr>
						<td><code>{a.action}</code></td>
						<td>{a.actor ?? m.ui_admin_the_service()}</td>
						<td class="muted">{ago(a.at, Date.now())}</td>
					</tr>
				{/each}
			</tbody>
		</table>
	{:else}
		<p class="muted">{m.ui_team_nothing_yet()}</p>
	{/if}
</section>
