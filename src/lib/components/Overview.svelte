<script lang="ts">
	import Evidence from '#lib/components/Evidence.svelte';
	import StatusPill from '#lib/components/StatusPill.svelte';
	import { firstRead } from '#lib/first-read.ts';
	import { lookAgain } from '#lib/background-refresh.svelte.ts';
	import { ago, duration, plural, STATUS_ORDER } from '#lib/format.ts';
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

<svelte:head><title>Overview · Project Magic</title></svelte:head>

<div class="head">
	<div>
		<h1>Overview</h1>
		<p class="muted">What is planned, in flight and done, across every project.</p>
	</div>
	<p class="totals">
		{plural(tracked.length, 'project')} · {inFlight} in flight ·
		<strong>{waiting} waiting on you</strong>
	</p>
</div>

{@render children?.()}

{#if data.start}
	<section class="panel start">
		{#if data.start.pending}
			<h2>Waiting for approval</h2>
			<p>
				This team is waiting for a Project Magic administrator to approve it. Once it is approved,
				you can connect GitHub here.
			</p>
		{:else if data.start.noAccess}
			<h2>No projects for you yet</h2>
			<p>
				This team has projects, but you haven’t been given access to any of them. Ask one of its
				admins.
			</p>
		{:else if data.start.connected}
			<h2>Adding your repositories</h2>
			<p>
				GitHub is connected. Its repositories appear here once their first sync has finished, which
				usually takes a minute. If none appear, check which repositories the App can see on
				<a href="/tenant/installations">Installations</a>.
			</p>
		{:else if data.start.admin}
			<h2>Next: connect GitHub</h2>
			<p>
				Project Magic reads your projects from GitHub. Install the Project Magic App on your own
				account or on an organisation you own, and choose the repositories it can see. GitHub then
				brings you back here.
			</p>
			<form method="POST" action="/tenant/installations/connect">
				<button class="button primary">Install on a GitHub account</button>
			</form>
			<p class="muted small">
				Already installed it? <a href="/tenant/installations">Connect an existing installation</a>.
			</p>
		{:else}
			<h2>No projects yet</h2>
			<p>
				This team has not connected GitHub yet. Only a team admin can do that, so ask one of them.
			</p>
		{/if}
	</section>
{/if}

{#snippet names(list: typeof others)}
	{#each list as o, i (o.repo)}{i ? ', ' : ''}<a href={o.base}>{o.repo}</a>{/each}
{/snippet}

{#if reading.length}
	<p class="reading" role="status">
		Reading {@render names(reading)} for the first time. {reading.length === 1 ? 'It' : 'They'} will appear
		here, usually within a minute.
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
							last commit {ago(c.lastCommit.at, data.now)} on <code>{c.lastCommit.branch}</code>
						</p>
					{/if}
				</div>
				<div class="badges">
					{#if c.pending}<span class="badge"
							>{c.pending} pending edit{c.pending === 1 ? '' : 's'}</span
						>{/if}
					{#if c.notices}<a class="badge warn" href="{c.base}#health"
							>{plural(c.notices, 'notice')}</a
						>{/if}
				</div>
			</div>

			{#if c.lastError}<p class="error" role="alert">Last sync failed: {c.lastError}</p>{/if}

			{#if c.fresh}
				<p class="fresh">
					It’s set up, with no items yet.
					{#if c.canEdit}<a href={c.base}>Add the first item</a>{/if}
				</p>
			{:else}
				<div class="counts">
					{#each STATUS_ORDER.filter((s) => s !== 'done' && c.counts[s]) as s (s)}
						<a href="{c.base}?status={encodeURIComponent(s)}"
							><StatusPill status={s} /> {c.counts[s]}</a
						>
					{/each}
					<span><StatusPill status="done" /> {c.done14} in 14 days</span>
				</div>
			{/if}

			{#if c.delivery?.has && !(c.fresh && quiet(c.delivery))}
				<p class="delivery small">
					<a href="{c.base}/delivery#deploys"
						>{plural(c.delivery.deploysThisWeek, 'deploy')} this week</a
					>
					·
					<a href="{c.base}/delivery#lead">lead time {duration(c.delivery.leadTimeHours)}</a>
					·
					<a href="{c.base}/delivery#restore"
						>{plural(c.delivery.bugs, 'production bug')} in 4 weeks</a
					>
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
							{c.waiting.length ? `Waiting on you · ${c.waitingCount}` : 'Ready to accept'}
						</div>
						{#if c.canAccept && c.acceptable}<a class="small" href="{c.base}/accept"
								>Accept {plural(c.acceptable, 'item')} together</a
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
											<button class="button small" title="Mark {w.id} done">Accept</button>
											<a
												class="button small"
												href="{c.base}/i/{w.id}#comment"
												title={w.status === 'built'
													? `Say what is wrong, and ${w.id} goes back to todo`
													: `Say what is wrong, for the agent working on ${w.id}`}>Send back</a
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
					<div class="label">In flight · {c.inFlight.length}</div>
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
												> <span class="muted">(inferred)</span></span
											>
										{:else if b.tasks.length}
											<span>→ plan {b.tasks.join(', ')}</span>
										{:else}
											<span class="warn-text">not in the backlog</span>
										{/if}
									</div>
									<div class="muted small">
										{b.ahead} ahead · {b.behind} behind ·
										{#if b.pr}<a href={b.pr.url}>PR #{b.pr.number}{b.pr.draft ? ' (draft)' : ''}</a
											>{:else}no PR{/if}
										· {ago(b.committedAt, data.now)} · “{b.message}”
									</div>
								</li>
							{/each}
						</ul>
					{:else}
						<p class="muted small">No branches with work on them.</p>
					{/if}
				</div>
			{/if}

			{#if c.plan}
				<div class="block">
					<div class="plan-head">
						<span>{c.plan.group}</span>
						<span class="muted small">{c.plan.done} of {c.plan.total} done</span>
					</div>
					<div class="bar">
						<span style="width: {(100 * c.plan.done) / Math.max(1, c.plan.total)}%"></span>
					</div>
					<p class="small">
						<span class="label">Next</span>
						<a href="{c.base}/plan#task-{c.plan.next.number}"><code>{c.plan.next.number}</code></a>
						<span class="next-title">{@html c.plan.next.titleHtml}</span>
					</p>
				</div>
			{/if}

			<p class="foot muted small">synced {ago(c.lastSyncAt, data.now)}</p>
		</section>
	{/each}
</div>

{#if others.length}
	<p class="muted small others">
		Also installed, without a backlog: {@render names(others)}.
	</p>
{/if}
{#if unread.length}
	<p class="muted small others">
		Couldn’t be read yet: {@render names(unread)}. Open {unread.length === 1 ? 'it' : 'one'} to see why.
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
