<script lang="ts">
	import Words from '#lib/components/Words.svelte';
	import { m } from '#lib/text.ts';
	import { getLocale } from '#lib/paraglide/runtime.js';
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
	// A Backlog.md task takes a change or a comment here, and nothing else (PM42).
	const task = $derived(!!page.data.project.canChangeTasks && !!data.item?.editable);
	const canChange = $derived(page.data.project.canEdit || task);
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
					(result.data as { message?: string } | undefined)?.message ??
						m.ui_item_comment_not_saved()
				);
			else if (result.type === 'error') commentError = m.ui_item_comment_not_saved();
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
		if (a.by)
			return a.rule ? m.ui_item_by_person_rule({ person: `@${a.by}`, rule: a.rule }) : `@${a.by}`;
		return a.rule ? m.ui_item_by_rule({ rule: a.rule }) : m.ui_item_by_deleted();
	};
	const RULES: Record<number, () => string> = {
		1: m.ui_item_rule_done,
		2: m.ui_item_rule_pr,
		3: m.ui_item_rule_branch,
		4: m.ui_item_rule_meta,
		5: m.ui_item_rule_task,
		6: m.ui_item_rule_none
	};
</script>

<svelte:head
	><title
		>{data.item?.id ?? data.done?.id ?? data.deleted?.id ?? page.params.id} · {page.data.project
			.name}</title
	></svelte:head
>

{#if !data.adding}
	<p class="back small"><a href={base}>{m.ui_item_all_items()}</a></p>
{/if}

{#if data.adding}
	<p class="muted" role="status" aria-live="polite">
		{#snippet id()}<code>{page.params.id}</code>{/snippet}
		<Words message={m.ui_item_adding} parts={{ id }} />
	</p>
{:else if data.deleted}
	<article class="item">
		<div class="main">
			<p class="muted"><code>{data.deleted.id}</code> · {m.ui_item_deleted()}</p>
			<h2>{data.deleted.title}</h2>
			<p class="muted small">
				{#snippet commit()}<a href="{data.repoUrl}/commit/{data.deleted?.commit}"
						><code>{data.deleted?.commit.slice(0, 7)}</code></a
					>{/snippet}
				<Words
					message={data.deleted.by ? m.ui_item_deleted_from_by : m.ui_item_deleted_from}
					parts={{ commit }}
					values={{ when: ago(data.deleted.at), person: `@${data.deleted.by}` }}
				/>
			</p>
			<div class="prose">{@html data.deleted.bodyHtml}</div>
		</div>
	</article>
{:else if data.done}
	<article class="item">
		<div class="main">
			<p class="muted"><code>{data.done.id}</code> · {m.ui_item_shipped()}</p>
			<h2>{data.done.title}</h2>
			<p class="muted small">
				{m.ui_item_removed({ when: ago(data.done.at) })}
				{#if data.done.commit}{#snippet commit()}<a href="{data.repoUrl}/commit/{data.done?.commit}"
							><code>{data.done?.commit?.slice(0, 7)}</code></a
						>{/snippet}<Words message={m.ui_item_in_commit} parts={{ commit }} />{/if}
				{#if data.done.pr}· <a href="{data.repoUrl}/pull/{data.done.pr}"
						>{m.ui_evidence_pr({ number: data.done.pr })}</a
					>{/if}. {#if data.accepted}{m.ui_item_accepted_by({
						when: ago(data.accepted.at),
						who: acceptedBy(data.accepted)
					})}{/if}
				{m.ui_item_last_text()}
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
				{#if it.star}<span class="tag star">{m.ui_item_on_the_cut_line()}</span>{/if}
				{#if it.job}<span class="tag">{it.job}</span>{/if}
				{#if it.size}<span class="tag mono">{it.size}</span>{/if}
				{#if it.assignee}<span class="tag mono" title={m.ui_filter_for()}
						>{m.ui_item_for({ assignee: it.assignee })}</span
					>{/if}
				{#if it.type === 'bug'}<span class="tag bug">{m.ui_row_bug()}</span>{/if}
				{#if it.epic}<a class="tag mono" href={it.epicHref} title={m.ui_filter_epic()}>{it.epic}</a
					>{/if}
				{#if it.pending}<span class="tag pending">{m.ui_item_pending_edit()}</span>{/if}
			</p>
			<div class="title-row">
				<h2>{@html it.titleHtml}</h2>
				{#if canChange}<a class="button" href="{base}/i/{encodeURIComponent(it.id)}/edit"
						>{m.ui_project_edit()}</a
					>{/if}
			</div>
			{#if it.found || it.raised}<p class="muted small">
					{#if it.found}{m.ui_item_found_in({ where: it.found })}{/if}
					{#if it.raised}{m.ui_item_raised({ when: it.raised })}{/if}
				</p>{/if}
			{#if it.changeRaw != null || data.accept !== 'none'}
				<p class="muted small">
					{m.ui_item_change({ change: it.change })}{#if it.changeAssumed}
						{m.ui_item_assumed({
							why:
								it.changeRaw === ''
									? m.ui_item_empty()
									: it.changeRaw != null
										? m.ui_item_assumed_unknown({ value: it.changeRaw })
										: m.ui_item_no_change_key()
						})}{/if}.
					{#if it.change === 'customer'}{m.ui_item_customers_will_notice_it()}{/if}
					{#if it.change === 'reviewed'}{m.ui_item_internal_but_a_person_approves()}{/if}
					{#if it.change === 'routine'}{m.ui_item_internal_its_pull_request_needs()}{/if}
				</p>
			{/if}
			{#if data.failed}<p class="error small" role="alert">
					{m.ui_item_didnt_save({
						op: data.failed.op,
						id: data.item.id,
						when: ago(data.failed.at),
						error: data.failed.error
					})}
				</p>{/if}
			{#if page.url.searchParams.get('pending')}<p class="muted small">
					{m.ui_item_saved_reaches({ branch: data.main ?? '' })}
				</p>{/if}
			{#if it.reply}
				<div class="reply-notice small" role="status">
					<span>{m.ui_item_agent_replied({ date: it.reply })}</span>
					{#if page.data.project.canEdit && (it.status !== 'built' || page.data.project.canAccept)}
						<form method="POST" action="{editUrl}?/read" use:enhance>
							<button class="button">{m.ui_item_mark_read()}</button>
						</form>
					{/if}
				</div>
			{/if}
			<div class="prose">{@html it.bodyHtml}</div>

			{#if canChange}
				<form
					method="POST"
					action="{editUrl}?/comment"
					class="comment-form"
					use:enhance={sendComment}
				>
					<label class="label" for="comment">{m.ui_item_comment_for_the_agents()}</label>
					<textarea
						id="comment"
						name="text"
						rows="4"
						maxlength="4000"
						bind:value={comment}
						placeholder={m.ui_item_what_should_agent({ id: it.id })}></textarea>
					{#snippet key()}<code>{m.ui_item_comment()}</code>{/snippet}
					{#snippet agent()}<code>{m.ui_item_agent()}</code>{/snippet}
					{#snippet login()}<code>@{page.data.user?.login ?? 'nickwhiteley'}</code>{/snippet}
					<p class="muted small">
						{#if task}
							{m.ui_task_comment_added()}
						{:else}
							<Words
								message={it.status === 'built' || it.status === 'done'
									? m.ui_item_comment_added_back
									: m.ui_item_comment_added}
								parts={{ key }}
								values={{ id: it.id }}
							/>
						{/if}
						{#if openPrs.length}
							{m.ui_item_also_posted({
								prs: new Intl.ListFormat(getLocale()).format(
									openPrs.map((p) => m.ui_evidence_pr({ number: p.number }))
								)
							})}{/if}
						<Words message={m.ui_item_write_who} parts={{ agent, login }} />
					</p>
					{#if commentError}<p class="error small" role="alert">{commentError}</p>{/if}
					<div class="comment-actions">
						{#if !task}
							<label class="small"
								>{m.ui_filter_for()}
								<select name="for" bind:value={forValue}>
									<option value="">{m.ui_filter_anyone()}</option>
									{#each forOptions as a (a)}<option value={a}>{a}</option>{/each}
								</select>
							</label>
						{/if}
						<button class="button" disabled={commenting || !comment.trim()} aria-busy={commenting}
							>{commenting ? m.ui_item_commenting() : m.ui_item_comment_button()}</button
						>
					</div>
				</form>
			{/if}

			{#if it.olderCopies.length}
				<p class="muted small older">
					{m.ui_item_older_copies()}
					{#each it.olderCopies as b, i (b)}{i ? ', ' : ''}<code>{b}</code>{/each}.
				</p>
			{/if}
			{#if it.diffs.length}
				<section class="diffs">
					<h3>{m.ui_item_on_branches()}</h3>
					{#each it.diffs as d (d.branch)}
						{#snippet branch()}<code>{d.branch}</code>{/snippet}
						<p class="muted small">
							<Words message={m.ui_item_mains_against} parts={{ branch }} />
						</p>
						<pre class="diff">{#each d.lines as l, i (i)}<span class={l.kind}
									>{l.kind === 'add' ? '+ ' : l.kind === 'del' ? '- ' : '  '}{l.text}
</span>{/each}</pre>
					{/each}
				</section>
			{/if}
		</div>

		<aside>
			<section>
				<div class="label">{m.ui_form_status()}</div>
				<p>
					<StatusPill status={it.status} />{#if it.blocked && it.status !== 'blocked'}
						<StatusPill status="blocked" small />{/if}
				</p>
				<p class="small">{it.source}</p>
				<p class="muted small">
					{it.rule === 2 || it.rule === 3
						? m.ui_item_from_rule_detail({ rule: RULES[it.rule](), detail: it.sourceDetail })
						: m.ui_item_from_rule({ rule: RULES[it.rule]() })}
				</p>
				{#if it.waitingHtml}{#snippet what()}{@html it.waitingHtml}{/snippet}
					<p class="waiting small">
						<Words message={m.ui_item_waiting_on} parts={{ what }} />
					</p>{/if}
				{#if it.comment}<p class="small">
						{m.ui_item_comment_waiting({ date: it.comment })}
					</p>{/if}
				{#each it.waits as w, ix (ix)}
					<p class="small">
						{#if w.href}<a href={w.href}><code>{w.ref}</code></a>{:else}<code>{w.ref}</code>{/if}
						{#if w.status}<StatusPill status={w.status} small />{#if w.title}
								<span class="muted">{w.title}</span>{/if}{:else}<span class="muted"
								>{m.ui_item_not_found()}</span
							>{/if}
					</p>
				{/each}
				{#if it.inferred && !page.data.ai?.optedOut}
					<p class="small">
						<em>{m.ui_item_inferred()}</em>: <StatusPill
							status={it.inferred.status}
							small
						/>{#if it.inferred.waiting}
							{m.ui_item_inferred_waiting({ what: it.inferred.waiting })}{/if}
					</p>
					<p class="muted small">
						{m.ui_item_proposed_by({ model: it.inferred.model })}
					</p>
				{/if}
				{#each it.drift as d, ix (ix)}
					<div class="drift small">
						<p>{@html d.html}</p>
						{#if page.data.project.canEdit}
							<button
								type="button"
								class="button small"
								title={m.ui_item_put_a_comment_for_the()}
								onclick={() => askAgent(d.ask)}>{m.ui_item_ask_the_agent()}</button
							>
						{/if}
					</div>
				{/each}
				{#if data.accepted}
					<p class="small">
						{m.ui_item_accepted_by({
							when: ago(data.accepted.at),
							who: acceptedBy(data.accepted)
						})}
					</p>
				{/if}
				{#if data.verdict}
					<p class="small">
						{#if data.verdict.rule}
							{m.ui_item_covered_by({ rule: data.verdict.rule })}{#if page.data.project.canAccept}: <a
									href="{base}/accept">{m.ui_item_accept_it_with_others()}</a
								>{/if}.
							{#if data.verdict.auto && data.verdict.autoWhy}{m.ui_item_not_auto({
									why: data.verdict.autoWhy
								})}{/if}
						{:else}
							{m.ui_item_waits_person({ why: data.verdict.why ?? '' })}
						{/if}
					</p>
				{/if}
				{#each data.behind ?? [] as a (a.itemId)}
					{#snippet item()}<a href="{base}/i/{encodeURIComponent(a.itemId)}"
							><code>{a.itemId}</code></a
						>{/snippet}
					<p class="small">
						<Words
							message={m.ui_item_names_accepted}
							parts={{ item }}
							values={{ when: ago(a.at), who: acceptedBy(a) }}
						/>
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
						<button class="button" title={m.ui_item_mark_done({ id: it.id })}
							>{m.ui_item_accept()}</button
						>
						<a
							class="button"
							href="#comment"
							title={it.status === 'built'
								? m.ui_item_send_back_built({ id: it.id })
								: m.ui_item_send_back_other({ id: it.id })}>{m.ui_item_send_back()}</a
						>
					</form>
				{/if}
			</section>

			{#if it.disagreements.length || it.hints.length || it.noMeta}
				<section class="notice">
					{#each it.disagreements as d, i (i)}<p class="small">{d}</p>{/each}
					{#each it.hints as h, ix (ix)}<p class="small">{m.ui_item_hint({ hint: h })}</p>{/each}
					{#if it.noMeta}<p class="small">
							{m.ui_item_this_item_has_no_meta()}
						</p>{/if}
				</section>
			{/if}

			{#if it.meta.length}
				<section>
					<div class="label">{m.ui_item_meta_line()}</div>
					<dl>
						{#each it.meta as e, ix (ix)}<dt>{e.key}</dt>
							<dd>{@html e.html}</dd>{/each}
					</dl>
				</section>
			{/if}

			<section>
				<div class="label">{m.ui_item_linked()}</div>
				{#if !it.branches.length && !it.prs.length && !it.tasks.length && !it.inferredBranches.length && !it.elsewhere.prs.length && !it.elsewhere.waitedOnBy.length}<p
						class="muted small"
					>
						{m.ui_team_nothing_yet()}
					</p>{/if}
				<ul>
					{#each it.branches as b (b.name)}
						<li>
							<a href="{data.repoUrl}/tree/{b.name}"><code>{b.name}</code></a>
							<span class="muted"
								>{m.ui_item_ahead({ count: b.ahead })} · {ago(b.committedAt)}{b.active
									? ''
									: ` · ${m.ui_item_stale()}`}</span
							>
						</li>
					{/each}
					{#each it.inferredBranches as b (b)}
						<li class="inferred">
							<a href="{data.repoUrl}/tree/{b}"><code>{b}</code></a>
							<span class="muted">{m.ui_item_inferred_from_the_branchs_name()}</span>
						</li>
					{/each}
					{#each it.prs as p (p.number)}
						<li>
							<a href={p.url}>{m.ui_evidence_pr({ number: p.number })}</a>
							{p.title}
							<span class="muted"
								>{p.state.toLowerCase()}{p.draft ? `, ${m.ui_item_draft()}` : ''}</span
							>
						</li>
					{/each}
					{#each it.elsewhere.prs as p (`${p.repo}#${p.number}`)}
						<li>
							<a href={p.url}>{m.ui_item_repo_pr({ repo: p.repo, number: p.number })}</a>
							{p.title}
							<span class="muted"
								>{p.state.toLowerCase()}{p.draft ? `, ${m.ui_item_draft()}` : ''}</span
							>
						</li>
					{/each}
					{#each it.elsewhere.waitedOnBy as w, ix (ix)}
						<li>
							<a href={w.href}><code>{w.repo}:{w.id}</code></a>
							<StatusPill status={w.status} small />
							<span class="muted">{m.ui_item_waits_on_this({ title: w.title ?? '' })}</span>
						</li>
					{/each}
					{#each it.tasks as t, ix (ix)}
						<li>
							{#snippet number()}<code>{t.number}</code>{/snippet}
							<a href="{base}/plan#task-{t.number}"
								><Words message={m.ui_item_plan_task} parts={{ number }} /></a
							>
							<StatusPill status={t.status} small /> <span class="muted">{@html t.titleHtml}</span>
						</li>
					{/each}
				</ul>
			</section>

			<section>
				<div class="label">{m.ui_item_where()}</div>
				<p class="small">
					{it.section ?? m.ui_item_before_first_section()} ·
					<a href="{data.repoUrl}/blob/{data.main}/backlog.md#L{it.line}"
						>{m.ui_item_backlog_line({ line: it.line })}</a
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
