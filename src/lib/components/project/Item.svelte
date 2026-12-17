<script lang="ts">
	import { enhance, type SubmitFunction } from '$app/forms';
	import { page } from '$app/state';
	import type { ItemPage } from '#lib/server/project-views.ts';
	import StatusPill from '#lib/components/StatusPill.svelte';
	import { refreshIn } from '#lib/background-refresh.svelte.ts';
	import { ago } from '#lib/format.ts';
	import { firstMention } from '#lib/core/assignee.ts';
	import Evidence from '#lib/components/Evidence.svelte';

	let { data }: { data: ItemPage } = $props();
	// An item just added that the sync hasn't brought in yet: look again shortly (PM17).
	$effect(() => {
		if (!data.adding) return;
		return refreshIn(2000);
	});
	const base = $derived(page.data.project.base as string);
	const editUrl = $derived(`${base}/i/${encodeURIComponent(page.params.id!)}/edit`);
	const openPrs = $derived(
		(data.item?.prs ?? []).filter((p) => p.state === 'OPEN' && p.branch !== 'projectmagic')
	);
	// A comment for the agents (PM32). The action is the edit page's, so its answer is read here.
	let comment = $state('');
	let commenting = $state(false);
	let commentError = $state<string | null>(null);
	const sendComment: SubmitFunction = () => {
		commenting = true;
		commentError = null;
		return async ({ result, update }) => {
			if (result.type === 'failure')
				commentError = String(
					(result.data as { message?: string } | undefined)?.message ?? 'The comment wasn’t saved.'
				);
			else if (result.type === 'error') commentError = 'The comment wasn’t saved.';
			else {
				comment = '';
				await update();
			}
			commenting = false;
		};
	};
	// Who the item is for after the comment (PM45). It starts at the item's For, and the comment's
	// first @mention sets it as you type; choosing another afterwards keeps the choice.
	let forValue = $state('');
	let lastMention: string | null = null;
	// Compared as text, so a background reload with the same answer keeps what was chosen (BUG4).
	const startFor = $derived(`${page.params.id} ${data.item?.commentFor ?? ''}`);
	$effect.pre(() => {
		forValue = startFor.slice(startFor.indexOf(' ') + 1);
		lastMention = null;
	});
	const mention = $derived(data.item ? firstMention(comment, data.item.logins) : null);
	$effect(() => {
		if (mention === lastMention) return;
		lastMention = mention;
		if (mention) forValue = mention;
	});
	// A drift notice's question for the agent (PM40): into the comment box, to edit and send.
	function askAgent(text: string) {
		comment = text;
		forValue = 'agent';
		const box = document.getElementById('comment');
		box?.scrollIntoView({ block: 'center' });
		box?.focus();
	}
	const forOptions = $derived(
		[...new Set([...(data.item?.forChoices ?? []), forValue].filter(Boolean))].sort()
	);
	const acceptedBy = (a: { by: string | null; rule: string | null }) => {
		if (a.by) return `@${a.by}${a.rule ? `, under the rule “${a.rule}”` : ''}`;
		return a.rule ? `the rule “${a.rule}”` : 'someone whose account has been deleted';
	};
	const RULES: Record<number, string> = {
		1: 'done in the backlog',
		2: 'a linked pull request is open',
		3: 'main says todo, but a branch shows work under way',
		4: 'the item’s meta line on main',
		5: 'no meta line, so the linked plan task',
		6: 'no meta line and no other evidence'
	};
</script>

<svelte:head
	><title
		>{data.item?.id ?? data.done?.id ?? data.deleted?.id ?? page.params.id} · {page.data.project
			.name}</title
	></svelte:head
>

{#if !data.adding}
	<p class="back small"><a href={base}>← All items</a></p>
{/if}

{#if data.adding}
	<p class="muted" role="status" aria-live="polite">
		Adding <code>{page.params.id}</code>. It shows here as soon as GitHub has it.
	</p>
{:else if data.deleted}
	<article class="item">
		<div class="main">
			<p class="muted"><code>{data.deleted.id}</code> · deleted</p>
			<h2>{data.deleted.title}</h2>
			<p class="muted small">
				Deleted from the backlog {ago(data.deleted.at)}{#if data.deleted.by}
					by @{data.deleted.by}{/if}
				in
				<a href="{data.repoUrl}/commit/{data.deleted.commit}"
					><code>{data.deleted.commit.slice(0, 7)}</code></a
				>. It was never shipped. Its last text on main:
			</p>
			<div class="prose">{@html data.deleted.bodyHtml}</div>
		</div>
	</article>
{:else if data.done}
	<article class="item">
		<div class="main">
			<p class="muted"><code>{data.done.id}</code> · shipped</p>
			<h2>{data.done.title}</h2>
			<p class="muted small">
				Removed from the backlog {ago(data.done.at)}
				{#if data.done.commit}in <a href="{data.repoUrl}/commit/{data.done.commit}"
						><code>{data.done.commit.slice(0, 7)}</code></a
					>{/if}
				{#if data.done.pr}· <a href="{data.repoUrl}/pull/{data.done.pr}">PR #{data.done.pr}</a
					>{/if}. {#if data.accepted}Accepted {ago(data.accepted.at)} by {acceptedBy(
						data.accepted
					)}.{/if} Its last text on main:
			</p>
			<div class="prose">{@html data.done.bodyHtml}</div>
		</div>
	</article>
{:else if data.item}
	{@const it = data.item}
	<article class="item">
		<div class="main">
			<p class="meta-line">
				<code class="id">{it.id}</code>
				{#if it.star}<span class="tag star">★ on the cut line</span>{/if}
				{#if it.job}<span class="tag">{it.job}</span>{/if}
				{#if it.size}<span class="tag mono">{it.size}</span>{/if}
				{#if it.assignee}<span class="tag mono" title="For">for {it.assignee}</span>{/if}
				{#if it.type === 'bug'}<span class="tag bug">bug</span>{/if}
				{#if it.epic}<a class="tag mono" href={it.epicHref} title="Epic">{it.epic}</a>{/if}
				{#if it.pending}<span class="tag pending">pending edit</span>{/if}
			</p>
			<div class="title-row">
				<h2>{@html it.titleHtml}</h2>
				{#if page.data.project.canEdit}<a
						class="button"
						href="{base}/i/{encodeURIComponent(it.id)}/edit">Edit</a
					>{/if}
			</div>
			{#if it.found || it.raised}<p class="muted small">
					{#if it.found}Found in {it.found}.{/if}
					{#if it.raised}Raised {it.raised}.{/if}
				</p>{/if}
			{#if it.changeRaw != null || data.accept !== 'none'}
				<p class="muted small">
					Change: {it.change}{#if it.changeAssumed}
						(assumed: {#if it.changeRaw === ''}(empty){:else if it.changeRaw != null}“{it.changeRaw}”
							isn’t a known kind{:else}no Change key{/if}){/if}.
					{#if it.change === 'customer'}Customers will notice it.{/if}
					{#if it.change === 'reviewed'}Internal, but a person approves the pull request.{/if}
					{#if it.change === 'routine'}Internal; its pull request needs no person’s review.{/if}
				</p>
			{/if}
			{#if data.failed}<p class="error small" role="alert">
					Your {data.failed.op} of {data.item.id}
					{ago(data.failed.at)} didn’t save: {data.failed.error}
				</p>{/if}
			{#if page.url.searchParams.get('pending')}<p class="muted small">
					Saved. It reaches {data.main} when the edits PR is merged.
				</p>{/if}
			{#if it.reply}
				<div class="reply-notice small" role="status">
					<span>An agent replied to a comment on {it.reply}. Its reply is under Comments.</span>
					{#if page.data.project.canEdit && (it.status !== 'built' || page.data.project.canAccept)}
						<form method="POST" action="{editUrl}?/read" use:enhance>
							<button class="button">Mark read</button>
						</form>
					{/if}
				</div>
			{/if}
			<div class="prose">{@html it.bodyHtml}</div>

			{#if page.data.project.canEdit}
				<form
					method="POST"
					action="{editUrl}?/comment"
					class="comment-form"
					use:enhance={sendComment}
				>
					<label class="label" for="comment">Comment for the agents</label>
					<textarea
						id="comment"
						name="text"
						rows="4"
						maxlength="4000"
						bind:value={comment}
						placeholder="What should the agent working on {it.id} know?"></textarea>
					<p class="muted small">
						It is added to the item under Comments, signed and dated, with <code>Comment:</code> set
						so the agents read it{#if it.status === 'built' || it.status === 'done'}, and {it.id} goes
							back to todo{/if}.{#if openPrs.length}
							It is also posted on {#each openPrs as p, i (p.number)}{i ? ' and ' : ''}PR #{p.number}{/each}.{/if}
						Write <code>@agent</code> or a login, such as
						<code>@{page.data.user?.login ?? 'nickwhiteley'}</code>, to say who it is for.
					</p>
					{#if commentError}<p class="error small" role="alert">{commentError}</p>{/if}
					<div class="comment-actions">
						<label class="small"
							>For
							<select name="for" bind:value={forValue}>
								<option value="">anyone</option>
								{#each forOptions as a (a)}<option value={a}>{a}</option>{/each}
							</select>
						</label>
						<button class="button" disabled={commenting || !comment.trim()} aria-busy={commenting}
							>{commenting ? 'Commenting…' : 'Comment'}</button
						>
					</div>
				</form>
			{/if}

			{#if it.olderCopies.length}
				<p class="muted small older">
					Other branches carry a different copy of this item, usually because they are behind main:
					{#each it.olderCopies as b, i (b)}{i ? ', ' : ''}<code>{b}</code>{/each}.
				</p>
			{/if}
			{#if it.diffs.length}
				<section class="diffs">
					<h3>On branches</h3>
					{#each it.diffs as d (d.branch)}
						<p class="muted small">Main’s version against <code>{d.branch}</code>’s:</p>
						<pre class="diff">{#each d.lines as l, i (i)}<span class={l.kind}
									>{l.kind === 'add' ? '+ ' : l.kind === 'del' ? '- ' : '  '}{l.text}
</span>{/each}</pre>
					{/each}
				</section>
			{/if}
		</div>

		<aside>
			<section>
				<div class="label">Status</div>
				<p>
					<StatusPill status={it.status} />{#if it.blocked && it.status !== 'blocked'}
						<StatusPill status="blocked" small />{/if}
				</p>
				<p class="small">{it.source}</p>
				<p class="muted small">
					From {RULES[it.rule]}{it.rule === 2 || it.rule === 3 ? ` (${it.sourceDetail})` : ''}.
				</p>
				{#if it.waitingHtml}<p class="waiting small">Waiting on {@html it.waitingHtml}</p>{/if}
				{#if it.comment}<p class="small">
						A comment of {it.comment} is waiting for an agent to read it.
					</p>{/if}
				{#each it.waits as w, ix (ix)}
					<p class="small">
						{#if w.href}<a href={w.href}><code>{w.ref}</code></a>{:else}<code>{w.ref}</code>{/if}
						{#if w.status}<StatusPill status={w.status} small />{#if w.title}
								<span class="muted">{w.title}</span>{/if}{:else}<span class="muted">not found</span
							>{/if}
					</p>
				{/each}
				{#if it.inferred && !page.data.ai?.optedOut}
					<p class="small">
						<em>Inferred</em>: <StatusPill
							status={it.inferred.status}
							small
						/>{#if it.inferred.waiting}
							waiting on {it.inferred.waiting}{/if}
					</p>
					<p class="muted small">
						Proposed by {it.inferred.model} from this item’s text. Add a meta line to replace it.
					</p>
				{/if}
				{#each it.drift as d, ix (ix)}
					<div class="drift small">
						<p>{@html d.html}</p>
						{#if page.data.project.canEdit}
							<button
								type="button"
								class="button small"
								title="Put a comment for the agent in the box below, to edit and send"
								onclick={() => askAgent(d.ask)}>Ask the agent</button
							>
						{/if}
					</div>
				{/each}
				{#if data.accepted}
					<p class="small">
						Accepted {ago(data.accepted.at)} by {acceptedBy(data.accepted)}.
					</p>
				{/if}
				{#if data.verdict}
					<p class="small">
						{#if data.verdict.rule}
							Covered by the rule “{data.verdict.rule}”{#if page.data.project.canAccept}: <a
									href="{base}/accept">accept it with others</a
								>{/if}.
							{#if data.verdict.auto && data.verdict.autoWhy}Not accepted automatically: {data
									.verdict.autoWhy}.{/if}
						{:else}
							Waits for a person: {data.verdict.why}.
						{/if}
					</p>
				{/if}
				{#each data.behind ?? [] as a (a.itemId)}
					<p class="small">
						Names <a href="{base}/i/{encodeURIComponent(a.itemId)}"><code>{a.itemId}</code></a>,
						accepted {ago(a.at)} by {acceptedBy(a)}.
					</p>
				{/each}
				{#if it.evidence}
					<p class="small"><Evidence evidence={it.evidence} /></p>
				{/if}
				{#if page.data.project.canAccept && (it.status === 'built' || it.status === 'in review')}
					<form
						class="accept-row"
						method="POST"
						action="{base}/i/{encodeURIComponent(it.id)}/edit?/status"
					>
						<input type="hidden" name="status" value="done" />
						<input type="hidden" name="back" value="{base}/i/{encodeURIComponent(it.id)}" />
						<button class="button" title="Mark {it.id} done">Accept</button>
						<a
							class="button"
							href="#comment"
							title={it.status === 'built'
								? `Say what is wrong, and ${it.id} goes back to todo`
								: `Say what is wrong, for the agent working on ${it.id}`}>Send back</a
						>
					</form>
				{/if}
			</section>

			{#if it.disagreements.length || it.hints.length || it.noMeta}
				<section class="notice">
					{#each it.disagreements as d, i (i)}<p class="small">{d}</p>{/each}
					{#each it.hints as h, ix (ix)}<p class="small">Hint: {h}</p>{/each}
					{#if it.noMeta}<p class="small">
							This item has no meta line, so its status is inferred.
						</p>{/if}
				</section>
			{/if}

			{#if it.meta.length}
				<section>
					<div class="label">Meta line</div>
					<dl>
						{#each it.meta as e, ix (ix)}<dt>{e.key}</dt>
							<dd>{@html e.html}</dd>{/each}
					</dl>
				</section>
			{/if}

			<section>
				<div class="label">Linked</div>
				{#if !it.branches.length && !it.prs.length && !it.tasks.length && !it.inferredBranches.length && !it.elsewhere.prs.length && !it.elsewhere.waitedOnBy.length}<p
						class="muted small"
					>
						Nothing yet.
					</p>{/if}
				<ul>
					{#each it.branches as b (b.name)}
						<li>
							<a href="{data.repoUrl}/tree/{b.name}"><code>{b.name}</code></a>
							<span class="muted"
								>{b.ahead} ahead · {ago(b.committedAt)}{b.active ? '' : ' · stale'}</span
							>
						</li>
					{/each}
					{#each it.inferredBranches as b (b)}
						<li class="inferred">
							<a href="{data.repoUrl}/tree/{b}"><code>{b}</code></a>
							<span class="muted">inferred from the branch’s name; not used for status</span>
						</li>
					{/each}
					{#each it.prs as p (p.number)}
						<li>
							<a href={p.url}>PR #{p.number}</a>
							{p.title} <span class="muted">{p.state.toLowerCase()}{p.draft ? ', draft' : ''}</span>
						</li>
					{/each}
					{#each it.elsewhere.prs as p (`${p.repo}#${p.number}`)}
						<li>
							<a href={p.url}>{p.repo} PR #{p.number}</a>
							{p.title} <span class="muted">{p.state.toLowerCase()}{p.draft ? ', draft' : ''}</span>
						</li>
					{/each}
					{#each it.elsewhere.waitedOnBy as w, ix (ix)}
						<li>
							<a href={w.href}><code>{w.repo}:{w.id}</code></a>
							<StatusPill status={w.status} small />
							<span class="muted">waits on this: {w.title}</span>
						</li>
					{/each}
					{#each it.tasks as t, ix (ix)}
						<li>
							<a href="{base}/plan#task-{t.number}">Plan task <code>{t.number}</code></a>
							<StatusPill status={t.status} small /> <span class="muted">{@html t.titleHtml}</span>
						</li>
					{/each}
				</ul>
			</section>

			<section>
				<div class="label">Where</div>
				<p class="small">
					{it.section ?? 'Before the first section'} ·
					<a href="{data.repoUrl}/blob/{data.main}/backlog.md#L{it.line}"
						>backlog.md line {it.line}</a
					>
				</p>
			</section>
		</aside>
	</article>
{/if}

<style>
	.back {
		margin: 0 0 0.5rem;
	}
	.back a {
		text-decoration: none;
		color: var(--text-2);
	}
	.item {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 20rem;
		gap: 2.5rem;
		align-items: start;
	}
	h2 {
		font-size: 32px;
		margin: 0.3rem 0 1.25rem;
	}
	.title-row {
		display: flex;
		justify-content: space-between;
		align-items: start;
		gap: 1rem;
	}
	.title-row .button {
		margin-top: 0.6rem;
	}
	.meta-line {
		display: flex;
		gap: 0.4rem;
		align-items: center;
		margin: 0;
	}
	.id {
		font-size: 14px;
	}
	.tag {
		font: 600 10.5px/16px var(--sans);
		border: 1px solid var(--line-strong);
		border-radius: 4px;
		padding: 0 0.35rem;
		color: var(--text-2);
	}
	.tag.mono {
		font-family: var(--mono);
		font-weight: 500;
	}
	.tag.star {
		color: var(--warn);
		border-color: var(--warn);
	}
	.tag.bug {
		border-color: var(--danger);
		color: var(--danger);
	}
	.tag.pending {
		color: var(--accent);
		border-color: var(--accent);
	}
	.small {
		font-size: 13px;
		margin: 0.3rem 0;
	}
	aside {
		display: flex;
		flex-direction: column;
		gap: 1rem;
		position: sticky;
		top: 4rem;
	}
	aside section {
		background: var(--card);
		border: 1px solid var(--line);
		border-radius: 8px;
		padding: 0.75rem 0.9rem;
	}
	aside .notice {
		background: var(--warn-bg);
		border-color: transparent;
		color: var(--warn);
	}
	.waiting {
		color: var(--warn);
	}
	.reply-notice {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
		background: var(--warn-bg);
		color: var(--warn);
		border-radius: 8px;
		padding: 0.5rem 0.9rem;
		margin: 0 0 1rem;
	}
	.reply-notice form {
		margin: 0;
	}
	.comment-form {
		display: flex;
		flex-direction: column;
		align-items: start;
		gap: 0.4rem;
		margin-top: 2rem;
	}
	.drift {
		border-left: 3px solid var(--warn);
		background: var(--warn-bg);
		padding: 0.4rem 0.6rem;
		margin: 0.5rem 0;
	}
	.drift p {
		margin: 0 0 0.3rem;
	}
	.accept-row {
		display: flex;
		gap: 0.5rem;
		align-items: center;
	}
	.comment-actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.75rem;
	}
	.comment-form textarea {
		border: 1px solid var(--line-strong);
		background: var(--card);
		border-radius: var(--radius);
		padding: 0.4rem 0.55rem;
		width: 100%;
		font: inherit;
		font-size: 14px;
		line-height: 1.55;
		resize: vertical;
	}
	.error {
		color: var(--danger);
	}
	dl {
		display: grid;
		grid-template-columns: auto 1fr;
		gap: 0.2rem 0.75rem;
		margin: 0.4rem 0 0;
		font-size: 13px;
	}
	dt {
		color: var(--text-3);
	}
	dd {
		margin: 0;
	}
	ul {
		list-style: none;
		padding: 0;
		margin: 0.4rem 0 0;
		display: flex;
		flex-direction: column;
		gap: 0.4rem;
		font-size: 13px;
	}
	.diffs {
		margin-top: 2.5rem;
	}
	.inferred {
		border-left: 2px dashed var(--line-strong);
		padding-left: 0.4rem;
	}
	.older {
		margin-top: 2rem;
	}
	.diffs h3 {
		font-size: 22px;
	}
	.diff {
		background: var(--surface-1);
		border-radius: var(--radius);
		padding: 0.6rem 0;
		font: 12.5px/1.55 var(--mono);
		overflow-x: auto;
		white-space: pre-wrap;
	}
	.diff span {
		display: block;
		padding: 0 0.8rem;
	}
	.diff .add {
		background: var(--add-bg);
	}
	.diff .del {
		background: var(--del-bg);
	}
	@media (max-width: 1000px) {
		.item {
			grid-template-columns: 1fr;
		}
		aside {
			position: static;
		}
	}
</style>
