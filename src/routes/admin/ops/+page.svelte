<script lang="ts">
	import Words from '#lib/components/Words.svelte';
	import { m } from '#lib/text.ts';
	import AttentionList from '#lib/components/AttentionList.svelte';
	import { ago } from '#lib/format.ts';

	let { data, form } = $props();
	const n = $derived(data.now);
	const secs = (ms: number | null | undefined) =>
		ms == null ? '—' : `${(ms / 1000).toFixed(1)} s`;
	const pct = (b: { remaining: number; limit: number }) =>
		b.limit ? Math.round((b.remaining / b.limit) * 100) : 0;

	/** The health endpoint names these too, so the keys stay and only the words are looked up. */
	const CONFIGURED: Record<string, () => string> = {
		'GitHub App': m.ops_configured_github_app,
		'Webhook secret': m.ops_configured_webhook_secret,
		'Cron secret': m.ops_configured_cron_secret,
		Model: m.ops_configured_model,
		Billing: m.ops_configured_billing,
		'Slack app': m.ops_configured_slack_app,
		'Slack signing secret': m.ops_configured_slack_signing_secret
	};
</script>

<svelte:head><title>{m.ui_ops_operations_admin_project_magic()}</title></svelte:head>

<section class="block" id="attention">
	<h2>{m.ui_ops_needs_attention()}</h2>
	<AttentionList items={data.attention} />
</section>

<section class="block" id="now">
	<h2>{m.ui_ops_now()}</h2>
	<div class="stats">
		<div class="stat">
			<b><code>{n.version}</code></b><span class="muted"
				>{n.builtAt ? m.ui_ops_deployed_built({ when: ago(n.builtAt) }) : m.ui_ops_deployed()}</span
			>
		</div>
		<div class="stat" class:bad={!n.db.ok}>
			<b>{n.db.ok ? `${n.db.ms} ms` : m.ui_ops_down()}</b><span class="muted"
				>{m.ui_ops_database()}</span
			>
		</div>
		<div class="stat" class:bad={!!n.migrations?.missing.length}>
			<b
				>{n.migrations
					? `${n.migrations.shipped - n.migrations.missing.length}/${n.migrations.shipped}`
					: '?'}</b
			><span class="muted">{m.ui_ops_migrations_applied()}</span>
		</div>
		<div class="stat" class:bad={!n.cron.lastStartedAt}>
			<b>{ago(n.cron.lastStartedAt)}</b><span class="muted">{m.ui_ops_cron_last_ran()}</span>
		</div>
	</div>
	<p class="muted small pills">
		{#each Object.entries(n.configured) as [k, on] (k)}<span class="pill" class:active={on}
				>{CONFIGURED[k]?.() ?? k}: {on ? m.ui_ops_set() : m.ui_ops_not_set()}</span
			>{/each}
		{#snippet address()}<a href="/api/health"><code>{m.ui_ops_api_health()}</code></a>{/snippet}
		· <Words message={m.ui_ops_uptime_watch} parts={{ address }} />
	</p>
</section>

<section class="block" id="cron">
	<div class="row">
		<h2>{m.ui_ops_cron()}</h2>
		<form method="POST" action="?/fix">
			<input type="hidden" name="action" value="cron" /><input
				type="hidden"
				name="back"
				value="/admin/ops#cron"
			/>
			<button class="button">{m.ui_ops_run_it_now()}</button>
		</form>
	</div>
	<p class="muted small">
		{m.ui_ops_daily_at_05_00_utc()}
	</p>
	{#if data.runs.length}
		<div class="scroll">
			<table class="data">
				<thead
					><tr
						><th>{m.ui_ops_started()}</th><th>{m.ui_project_took()}</th><th>{m.ui_ops_steps()}</th
						></tr
					></thead
				>
				<tbody>
					{#each data.runs as r (r.id)}
						<tr>
							<td title={r.startedAt}>{ago(r.startedAt)}</td>
							<td
								>{r.endedAt
									? secs(Date.parse(r.endedAt) - Date.parse(r.startedAt))
									: m.ui_ops_running_or_died()}</td
							>
							<td class="steps pills">
								{#each r.steps as s (s.step)}
									<span
										class="pill"
										class:active={s.ok}
										class:suspended={!s.ok}
										title={[
											s.error ?? '',
											Object.entries(s.counts ?? {})
												.map(([k, v]) => `${k} ${v}`)
												.join(', '),
											secs(s.ms)
										]
											.filter(Boolean)
											.join(' · ')}>{s.step}</span
									>
								{/each}
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{:else}
		<p class="muted">{m.ui_ops_no_cron_run_is_recorded()}</p>
	{/if}
</section>

<section class="block" id="errors">
	<div class="row">
		<h2>{m.ui_ops_errors()}</h2>
		<form method="POST" action="?/ref" class="inline">
			<input
				type="search"
				name="ref"
				placeholder={m.ui_ops_reference_e_g_k3m9xq2a()}
				aria-label={m.ui_ops_error_reference()}
			/>
			<button class="button">{m.ui_ops_find()}</button>
		</form>
	</div>
	{#if form?.message}<p class="flash error" role="alert">{form.message}</p>{/if}
	{#if data.errors.length}
		<div class="scroll">
			<table class="data">
				<thead
					><tr
						><th>{m.ui_ops_error()}</th><th>{m.ui_item_where()}</th><th>{m.ui_ops_hour()}</th><th
							>{m.ui_ops_day()}</th
						><th>{m.ui_ops_week()}</th><th>{m.ui_ops_last()}</th></tr
					></thead
				>
				<tbody>
					{#each data.errors as e (e.fingerprint)}
						<tr>
							<td class="msg"
								><a href="/admin/ops/errors/{encodeURIComponent(e.fingerprint)}"
									>{e.message.slice(0, 140)}</a
								></td
							>
							<td><span class="pill">{e.source}</span> <code>{e.route ?? '—'}</code></td>
							<td>{e.hour}</td>
							<td>{e.day}</td>
							<td>{e.week}</td>
							<td title={e.lastSeen}>{ago(e.lastSeen)}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
		<p class="small"><a href="/admin/ops/errors">{m.ui_ops_all_errors_resolved_ones_too()}</a></p>
	{:else}
		<p class="muted">{m.ui_ops_no_unresolved_errors()}</p>
	{/if}
</section>

<section class="block" id="jobs">
	<h2>{m.ui_ops_background_work_last_24_hours()}</h2>
	{#if data.jobs.length}
		<div class="scroll">
			<table class="data">
				<thead
					><tr
						><th>{m.ui_ops_kind()}</th><th>{m.ui_ops_runs()}</th><th>{m.ui_ops_problems()}</th><th
							>{m.ui_ops_slowest()}</th
						></tr
					></thead
				>
				<tbody>
					{#each data.jobs as j (j.kind)}
						<tr class:bad={j.failed > 0}>
							<td><a href="/admin/ops/jobs?kind={encodeURIComponent(j.kind)}">{j.kind}</a></td>
							<td>{j.runs}</td>
							<td
								>{#if j.failed}<a
										href="/admin/ops/jobs?kind={encodeURIComponent(j.kind)}&outcome=problem"
										>{j.failed}</a
									>{:else}0{/if}</td
							>
							<td>{secs(j.slowestMs)}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{:else}
		<p class="muted">{m.ui_ops_nothing_recorded_in_the_last()}</p>
	{/if}
	<p class="small">
		<a href="/admin/ops/jobs">{m.ui_ops_every_run()}</a> ·
		<a href="/admin/ops/jobs?outcome=problem">{m.ui_ops_only_problems()}</a>
	</p>
</section>

<section class="block" id="webhooks">
	<h2>{m.ui_ops_webhooks_last_24_hours()}</h2>
	{#if data.deliveries.length}
		<p class="pills">
			{#each data.deliveries as d (d.outcome)}<span
					class="pill"
					class:suspended={d.outcome === 'failed'}>{d.outcome}: {d.n}</span
				>{/each}
		</p>
	{:else}
		<p class="muted">{m.ui_ops_no_deliveries_in_the_last()}</p>
	{/if}
	<p class="small"><a href="/admin/ops/webhooks">{m.ui_ops_every_delivery()}</a></p>
</section>

<section class="block" id="github">
	<div class="row">
		<h2>{m.ui_project_github()}</h2>
		<form method="POST" action="?/fix">
			<input type="hidden" name="action" value="projects" /><input
				type="hidden"
				name="back"
				value="/admin/ops#github"
			/>
			<button class="button">{m.ui_ops_list_installations_again()}</button>
		</form>
	</div>
	{#if data.github.length}
		<div class="scroll">
			<table class="data">
				<thead
					><tr
						><th>{m.ui_ops_token()}</th><th>{m.ui_ops_resource()}</th><th>{m.ui_ops_left()}</th><th
							>{m.ui_ops_resets()}</th
						><th>{m.ui_ops_seen()}</th></tr
					></thead
				>
				<tbody>
					{#each data.github as b (b.scope + b.resource)}
						<tr class:bad={pct(b) < 20}>
							<td><code>{b.scope}</code></td>
							<td>{b.resource}</td>
							<td>
								{m.ui_ops_left_of({ remaining: b.remaining, limit: b.limit, percent: pct(b) })}
							</td>
							<td>{m.ui_ops_utc({ time: b.resetAt.slice(11, 16) })}</td>
							<td>{ago(b.updatedAt)}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{:else}
		<p class="muted">{m.ui_ops_no_calls_to_github_recorded()}</p>
	{/if}
</section>

<section class="block" id="ai">
	<h2>{m.ui_ops_ai_today()}</h2>
	{#if data.ai.usage.length || data.ai.failures.length}
		<p class="pills">
			{#each data.ai.failures as f (f.kind + f.outcome)}<span
					class="pill"
					class:active={f.outcome === 'ok'}
					class:suspended={f.outcome === 'failed'}>{f.kind} {f.outcome}: {f.n}</span
				>{/each}
		</p>
		<p class="muted small">
			{m.ui_ops_tokens()}
			{#each data.ai.usage as u, i (u.scope)}{i ? ' · ' : ''}<code>{u.scope}</code>
				{u.tokens}{/each}
		</p>
	{:else}
		<p class="muted">{m.ui_ops_no_ai_use_today()}</p>
	{/if}
</section>

<section class="block" id="alerts">
	<div class="row">
		<h2>{m.ui_admin_alerts()}</h2>
		<form method="POST" action="?/fix">
			<input type="hidden" name="action" value="alerts" /><input
				type="hidden"
				name="back"
				value="/admin/ops#alerts"
			/>
			<button class="button">{m.ui_ops_check_now()}</button>
		</form>
	</div>
	<p class="muted small">
		{#if data.alerts.connected}
			{m.ui_ops_sent_to_slack_when_a()}
		{:else}
			{#snippet settings()}<a href="/admin/settings#alerts">{m.ui_shell_settings()}</a>{/snippet}
			<Words message={m.ui_ops_not_sent} parts={{ settings }} />
		{/if}
	</p>
	{#if data.open.length}
		<ul class="open">
			{#each data.open as a (a.key)}
				<li>
					<b>{a.title}</b>
					<span class="muted"
						>{a.notifiedAt
							? m.ui_ops_since_sent({ when: ago(a.openedAt) })
							: m.ui_ops_since({ when: ago(a.openedAt) })}</span
					>
				</li>
			{/each}
		</ul>
	{:else}
		<p class="muted">{m.ui_ops_no_alerts()}</p>
	{/if}
</section>

<style>
	.block {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}
	.block h2 {
		margin: 0;
	}
	.row {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 0.75rem;
		flex-wrap: wrap;
	}
	.row form {
		margin: 0;
	}
	.inline {
		display: flex;
		gap: 0.4rem;
	}
	.inline input {
		border: 1px solid var(--line-strong);
		background: var(--card);
		border-radius: var(--radius);
		padding: 0.3rem 0.5rem;
		min-width: 0;
	}
	.stat.bad b,
	tr.bad td {
		color: var(--danger);
	}
	.stat b code {
		font-size: 22px;
	}
	.scroll {
		overflow-x: auto;
		max-width: 100%;
	}
	.msg {
		overflow-wrap: anywhere;
		min-width: 14rem;
	}
	.steps {
		min-width: 16rem;
	}
	.pills {
		display: flex;
		flex-wrap: wrap;
		gap: 0.3rem;
		align-items: center;
	}
	.open {
		margin: 0;
		padding-left: 1.2rem;
	}
	.small {
		font-size: 13px;
	}
</style>
