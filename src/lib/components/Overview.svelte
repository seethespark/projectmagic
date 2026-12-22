<script lang="ts">
	import Words from './Words.svelte';
	import Evidence from '#lib/components/Evidence.svelte';
	import StatusPill from '#lib/components/StatusPill.svelte';
	import { firstRead } from '#lib/first-read.ts';
	import { lookAgain } from '#lib/background-refresh.svelte.ts';
	import { ago, duration, STATUS_ORDER } from '#lib/format.ts';
	import { m } from '#lib/text.ts';

	import type { Snippet } from 'svelte';
	import type { Summary } from '#lib/server/summary.ts';
	import type { cardLine } from '#lib/server/delivery.ts';

	let {
		data,
		children
	}: {
		/** Said under the heading, before the projects. */
		children?: Snippet;
		data: {
			cards: (Summary & {
				base: string;
				canEdit: boolean;
				canAccept: boolean;
				delivery: ReturnType<typeof cardLine> | null;
				/** Built items the project's accept setting covers (PM68). */
				acceptable?: number;
			})[];
			start: { pending: boolean; admin: boolean; noAccess: boolean; connected: boolean } | null;
			now: number;
		};
	} = $props();
	const tracked = $derived(data.cards.filter((c) => c.hasBacklog));
	const cardless = $derived(data.cards.filter((c) => !c.hasBacklog));
	const others = $derived(cardless.filter((c) => firstRead(c) === 'done'));
	const reading = $derived(cardless.filter((c) => firstRead(c) === 'reading'));
	const unread = $derived(cardless.filter((c) => firstRead(c) === 'failed'));
	// Both end by themselves, in the background (BUG11).
	lookAgain(() =>
		reading.length || (data.start?.connected && !data.start.noAccess) ? data.now : null
	);
	const waiting = $derived(tracked.reduce((n, c) => n + c.waitingCount, 0));
	/** Four figures with nothing in any of them. */
	const quiet = (d: ReturnType<typeof cardLine>) =>
		!d.deploysThisWeek && d.leadTimeHours === null && !d.bugs && !d.queue;
	const inFlight = $derived(tracked.reduce((n, c) => n + c.inFlight.length, 0));
</script>

<svelte:head><title>{m.ui_over_overview_project_magic()}</title></svelte:head>

<div class="head">
	<div>
		<h1>{m.ui_shell_overview()}</h1>
		<p class="muted">{m.ui_over_what_is_planned_in_flight()}</p>
	</div>
	<p class="totals">
		{m.ui_over_projects({ count: tracked.length })} · {m.ui_over_in_flight({ count: inFlight })} ·
		<strong>{m.ui_over_waiting_on_you({ count: waiting })}</strong>
	</p>
</div>

{@render children?.()}

{#if data.start}
	<section class="panel start">
		{#if data.start.pending}
			<h2>{m.ui_over_waiting_for_approval()}</h2>
			<p>
				{m.ui_over_this_team_is_waiting_for()}
			</p>
		{:else if data.start.noAccess}
			<h2>{m.ui_over_no_projects_for_you_yet()}</h2>
			<p>
				{m.ui_over_this_team_has_projects_but()}
			</p>
		{:else if data.start.connected}
			<h2>{m.ui_over_adding_your_repositories()}</h2>
			{#snippet installations()}<a href="/tenant/installations">{m.ui_admin_tab_installations()}</a
				>{/snippet}
			<p><Words message={m.ui_over_appear_after_sync} parts={{ installations }} /></p>
		{:else if data.start.admin}
			<h2>{m.ui_over_next_connect_github()}</h2>
			<p>
				{m.ui_over_project_magic_reads_your_projects()}
			</p>
			<form method="POST" action="/tenant/installations/connect">
				<button class="button primary">{m.ui_team_install_on_a_github_account()}</button>
			</form>
			{#snippet connect()}<a href="/tenant/installations"
					>{m.ui_over_connect_an_existing_installation()}</a
				>{/snippet}
			<p class="muted small"><Words message={m.ui_over_already_installed} parts={{ connect }} /></p>
		{:else}
			<h2>{m.ui_over_no_projects_yet()}</h2>
			<p>
				{m.ui_over_this_team_has_not_connected()}
			</p>
		{/if}
	</section>
{/if}

{#snippet names(list: typeof others)}
	{#each list as o, i (o.repo)}{i ? ', ' : ''}<a href={o.base}>{o.repo}</a>{/each}
{/snippet}

{#if reading.length}
	<p class="reading" role="status">
		{#snippet repos()}{@render names(reading)}{/snippet}
		<Words
			message={m.ui_over_reading}
			parts={{ names: repos }}
			values={{ count: reading.length }}
		/>
	</p>
{/if}

<div class="cards">
	{#each tracked as c (c.repo)}
		<section class="card">
			<div class="top">
				<div>
					<h2><a href={c.base}>{c.name}</a></h2>
					{#if c.lastCommit}
						<p class="muted small">
							{#snippet branch()}<code>{c.lastCommit?.branch}</code>{/snippet}
							<Words
								message={m.ui_over_last_commit}
								parts={{ branch }}
								values={{ when: ago(c.lastCommit.at, data.now) }}
							/>
						</p>
					{/if}
				</div>
				<div class="badges">
					{#if c.pending}<span class="badge">{m.ui_over_pending({ count: c.pending })}</span>{/if}
					{#if c.notices}<a class="badge warn" href="{c.base}#health"
							>{m.ui_over_notices({ count: c.notices })}</a
						>{/if}
				</div>
			</div>

			{#if c.lastError}<p class="error" role="alert">
					{m.ui_over_sync_failed({ error: c.lastError })}
				</p>{/if}

			{#if c.fresh}
				<p class="fresh">
					{m.ui_over_set_up_no_items()}
					{#if c.canEdit}<a href={c.base}>{m.ui_first_add_the_first()}</a>{/if}
				</p>
			{:else}
				<div class="counts">
					{#each STATUS_ORDER.filter((s) => s !== 'done' && c.counts[s]) as s (s)}
						<a href="{c.base}?status={encodeURIComponent(s)}"
							><StatusPill status={s} /> {c.counts[s]}</a
						>
					{/each}
					<span><StatusPill status="done" /> {m.ui_over_done_14({ count: c.done14 })}</span>
				</div>
			{/if}

			{#if c.delivery?.has && !(c.fresh && quiet(c.delivery))}
				<p class="delivery small">
					<a href="{c.base}/delivery#deploys"
						>{m.ui_over_deploys({ count: c.delivery.deploysThisWeek })}</a
					>
					·
					<a href="{c.base}/delivery#lead"
						>{m.ui_over_lead_time({ time: duration(c.delivery.leadTimeHours) })}</a
					>
					·
					<a href="{c.base}/delivery#restore">{m.ui_over_bugs({ count: c.delivery.bugs })}</a>
					·
					<a href="{c.base}/delivery#queue"
						>{m.ui_overview_waiting_on_a_person({ count: c.delivery.queue })}</a
					>
				</p>
			{/if}

			{#if c.waiting.length || (c.canAccept && c.acceptable)}
				<div class="block">
					<div class="waiting-head">
						<div class="label">
							{c.waiting.length
								? m.ui_over_waiting_count({ count: c.waitingCount })
								: m.ui_over_ready_to_accept()}
						</div>
						{#if c.canAccept && c.acceptable}<a class="small" href="{c.base}/accept"
								>{m.ui_over_accept_together({ count: c.acceptable })}</a
							>{/if}
					</div>
					{#if c.waiting.length}<ul class="waiting">
							{#each c.waiting as w, i (i)}
								<li>
									<a href="{c.base}/i/{w.id}"><code>{w.id}</code> {w.title}</a>
									<StatusPill status={w.status} small />
									{#if c.canAccept && (w.status === 'built' || w.status === 'in review')}
										<form class="accept" method="POST" action="{c.base}/i/{w.id}/edit?/status">
											<input type="hidden" name="status" value="done" />
											<input type="hidden" name="back" value="/" />
											<button class="button small" title={m.ui_item_mark_done({ id: w.id })}
												>{m.ui_item_accept()}</button
											>
											<a
												class="button small"
												href="{c.base}/i/{w.id}#comment"
												title={w.status === 'built'
													? m.ui_item_send_back_built({ id: w.id })
													: m.ui_item_send_back_other({ id: w.id })}>{m.ui_item_send_back()}</a
											>
										</form>
									{/if}
									<div class="muted small">{@html w.waitingHtml}</div>
									{#if w.status === 'built' && c.delivery?.evidence?.[w.id]}
										<div><Evidence evidence={c.delivery.evidence[w.id]} /></div>
									{/if}
								</li>
							{/each}
						</ul>{/if}
				</div>
			{/if}

			{#if c.inFlight.length || !c.fresh}
				<div class="block">
					<div class="label">{m.ui_over_flight_count({ count: c.inFlight.length })}</div>
					{#if c.inFlight.length}
						<ul class="flight">
							{#each c.inFlight as b (b.name)}
								<li class:unlinked={b.unlinked}>
									<div class="row">
										<code>{b.name}</code>
										{#if b.items.length}
											<span
												>→ {#each b.items as it, i (i)}{i ? ', ' : ''}<a href="{c.base}/i/{it.id}"
														><code>{it.id}</code> {it.title}</a
													>{/each}</span
											>
										{:else if b.inferred}
											<span
												>→ <a class="inferred" href="{c.base}/i/{b.inferred.id}"
													><code>{b.inferred.id}</code> {b.inferred.title}</a
												> <span class="muted">{m.ui_over_inferred()}</span></span
											>
										{:else if b.tasks.length}
											<span>→ {m.ui_over_plan_tasks({ tasks: b.tasks.join(', ') })}</span>
										{:else}
											<span class="warn-text">{m.ui_project_not_in_the_backlog()}</span>
										{/if}
									</div>
									<div class="muted small">
										{m.ui_item_ahead({ count: b.ahead })} · {m.ui_over_behind({ count: b.behind })} ·
										{#if b.pr}<a href={b.pr.url}
												>{b.pr.draft
													? m.ui_over_draft_pr({ number: b.pr.number })
													: m.ui_evidence_pr({ number: b.pr.number })}</a
											>{:else}{m.ui_over_no_pr()}{/if}
										· {ago(b.committedAt, data.now)} · “{b.message}”
									</div>
								</li>
							{/each}
						</ul>
					{:else}
						<p class="muted small">{m.ui_over_no_branches_with_work_on()}</p>
					{/if}
				</div>
			{/if}

			{#if c.plan}
				<div class="block">
					<div class="plan-head">
						<span>{c.plan.group}</span>
						<span class="muted small"
							>{m.ui_plan_done_of({ done: c.plan.done, total: c.plan.total })}</span
						>
					</div>
					<div class="bar">
						<span style="width: {(100 * c.plan.done) / Math.max(1, c.plan.total)}%"></span>
					</div>
					<p class="small">
						<span class="label">{m.ui_over_next()}</span>
						<a href="{c.base}/plan#task-{c.plan.next.number}"><code>{c.plan.next.number}</code></a>
						<span class="next-title">{@html c.plan.next.titleHtml}</span>
					</p>
				</div>
			{/if}

			<p class="foot muted small">{m.ui_demo_synced({ when: ago(c.lastSyncAt, data.now) })}</p>
		</section>
	{/each}
</div>

{#if others.length}
	<p class="muted small others">
		{#snippet repos()}{@render names(others)}{/snippet}
		<Words message={m.ui_over_also_installed} parts={{ names: repos }} />
	</p>
{/if}
{#if unread.length}
	<p class="muted small others">
		{#snippet repos()}{@render names(unread)}{/snippet}
		<Words message={m.ui_over_unread} parts={{ names: repos }} values={{ count: unread.length }} />
	</p>
{/if}

<style>
	.fresh {
		margin: 0.6rem 0 0;
	}
	.reading {
		margin: 0 0 1rem;
	}
	.start {
		max-width: 40rem;
	}
	.delivery {
		margin: 0.4rem 0 0;
		color: var(--muted);
	}
	.head {
		display: flex;
		justify-content: space-between;
		align-items: end;
		gap: 1rem;
		margin-bottom: 1.5rem;
		flex-wrap: wrap;
	}
	h1 {
		font-size: 34px;
	}
	.head p {
		margin: 0.25rem 0 0;
	}
	.totals {
		background: var(--surface-2);
		padding: 0.35rem 0.8rem;
		border-radius: 999px;
		font-size: 13px;
	}
	.cards {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(100%, 520px), 1fr));
		gap: 1.25rem;
	}
	.card {
		background: var(--card);
		border: 1px solid var(--line);
		border-radius: 10px;
		padding: 1.1rem 1.25rem;
		display: flex;
		flex-direction: column;
		gap: 0.9rem;
	}
	.top {
		display: flex;
		justify-content: space-between;
		gap: 1rem;
	}
	h2 {
		font-size: 26px;
	}
	h2 a {
		text-decoration: none;
	}
	.small {
		font-size: 12.5px;
		margin: 0.15rem 0 0;
	}
	.badges {
		display: flex;
		gap: 0.4rem;
		align-items: start;
	}
	.badge {
		font-size: 12px;
		padding: 0.1rem 0.55rem;
		border-radius: 999px;
		background: var(--surface-3);
		text-decoration: none;
		white-space: nowrap;
	}
	.badge.warn {
		background: var(--warn-bg);
		color: var(--warn);
	}
	.error {
		color: var(--danger);
		margin: 0;
		font-size: 13px;
	}
	.counts {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem 0.9rem;
		font-size: 13px;
	}
	.counts a,
	.counts span {
		text-decoration: none;
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
	}
	.block {
		border-top: 1px solid var(--line);
		padding-top: 0.75rem;
	}
	ul {
		list-style: none;
		margin: 0.4rem 0 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 0.55rem;
	}
	ul a {
		text-decoration: none;
	}
	ul a:hover {
		text-decoration: underline;
	}
	.accept {
		display: inline;
		margin-left: 0.4rem;
	}
	.waiting-head {
		display: flex;
		justify-content: space-between;
		align-items: baseline;
		gap: 1rem;
	}
	.waiting li {
		display: grid;
		grid-template-columns: 1fr auto;
		align-items: start;
		gap: 0 0.5rem;
	}
	.waiting .muted {
		grid-column: 1 / -1;
	}
	.flight li {
		padding-left: 0.6rem;
		border-left: 2px solid var(--line);
	}
	.flight li.unlinked {
		border-left-color: var(--warn);
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem 0.5rem;
	}
	.inferred {
		border-bottom: 1px dashed var(--text-3);
	}
	.warn-text {
		color: var(--warn);
		font-size: 12.5px;
	}
	.plan-head {
		display: flex;
		justify-content: space-between;
		font-size: 13.5px;
	}
	.bar {
		height: 6px;
		background: var(--surface-3);
		border-radius: 3px;
		margin: 0.4rem 0;
		overflow: hidden;
	}
	.bar span {
		display: block;
		height: 100%;
		background: var(--st-done);
	}
	.foot {
		margin-top: auto;
		text-align: right;
	}
	.next-title {
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}
	.others {
		margin-top: 1.5rem;
	}
</style>
