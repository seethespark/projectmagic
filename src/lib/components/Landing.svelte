<script lang="ts">
	import Words from './Words.svelte';
	import { m } from '#lib/text.ts';
	import type { SignupMode } from '#lib/core/tenants.ts';
	import { CONTACT, REPO } from '#lib/site.ts';
	import PublicPage from './PublicPage.svelte';
	import Shot from './Shot.svelte';

	let { signup }: { signup: SignupMode } = $props();

	// The demo's AW12, as its branch changes it (src/lib/server/demo), with the code beside it.
	type Line = ['add' | 'del' | 'same', string];
	const COMMIT: { file: string; lines: Line[] }[] = [
		{
			file: 'src/invoices/number.ts',
			lines: [
				['add', '// One sequence, no gaps: see AW12.'],
				['add', 'export const nextNumber = (tx) =>'],
				['add', '  tx`update invoice_counter set n = n + 1 returning n`;']
			]
		},
		{
			file: 'backlog.md',
			lines: [
				['same', '### AW12 ★ Invoices as PDF — MONEY'],
				['del', '**Status:** todo · **Size:** M'],
				['add', '**Status:** in progress · **Size:** M'],
				['same', ''],
				[
					'add',
					'**Decided:** one sequence for the whole shop, with no gaps, because the tax office asks about gaps.'
				]
			]
		}
	];
	const MOMENTS = [
		{
			when: m.ui_landing_moment_starts,
			tracker: m.ui_landing_moment_starts_tracker,
			repo: m.ui_landing_moment_starts_repo
		},
		{
			when: m.ui_landing_moment_decides,
			tracker: m.ui_landing_moment_decides_tracker,
			repo: m.ui_landing_moment_decides_repo
		},
		{
			when: m.ui_landing_moment_reviews,
			tracker: m.ui_landing_moment_reviews_tracker,
			repo: m.ui_landing_moment_reviews_repo
		},
		{
			when: m.ui_landing_moment_merges,
			tracker: m.ui_landing_moment_merges_tracker,
			repo: m.ui_landing_moment_merges_repo
		},
		{
			when: m.ui_landing_moment_breaks,
			tracker: m.ui_landing_moment_breaks_tracker,
			repo: m.ui_landing_moment_breaks_repo
		}
	];
	const cta = $derived(
		signup === 'open'
			? {
					label: m.ui_landing_start(),
					note: m.ui_landing_start_note()
				}
			: signup === 'approval'
				? {
						label: m.ui_landing_request(),
						note: m.ui_landing_request_note()
					}
				: {
						label: m.ui_landing_sign_in(),
						note: m.ui_landing_sign_in_note()
					}
	);
</script>

<svelte:head>
	<title>{m.ui_landing_project_magic_your_backlog_in()}</title>
	<meta name="description" content={m.ui_landing_description()} />
</svelte:head>

<PublicPage>
	<section class="hero">
		<div>
			<h1>{m.ui_landing_one_version_of_the_truth()}</h1>
			<p class="lede">
				{m.ui_landing_your_backlog_belongs_in_the()}
			</p>
			<p class="ctas">
				<a class="button primary" href="/signin">{cta.label}</a>
				<a class="button" href="/demo">{m.ui_landing_see_a_demo_project()}</a>
			</p>
			<p class="note muted">{cta.note}</p>
		</div>
		<Shot name="overview" href="/demo" eager alt={m.ui_landing_a_project_on_the_overview()} />
	</section>

	<section class="why" id="why">
		<h2>{m.ui_landing_a_separate_tracker_is_a()}</h2>
		<div class="pair">
			<div>
				<p>
					{m.ui_landing_someone_has_to_keep_it()}
				</p>
				<p>
					{m.ui_landing_in_the_repository_there_is()}
				</p>
			</div>
			<figure class="commit">
				<div class="diff">
					<p class="message">{m.ui_landing_number_invoices_in_sequence()}</p>
					{#each COMMIT as f (f.file)}
						<p class="file">{f.file}</p>
						<pre><code
								>{#each f.lines as [kind, text], n (n)}<span class={kind}
										>{kind === 'add' ? '+ ' : kind === 'del' ? '- ' : '  '}{text}
</span>{/each}</code
							></pre>
					{/each}
				</div>
				<figcaption>
					{m.ui_landing_one_commit_the_work_the()}
				</figcaption>
			</figure>
		</div>
		<table>
			<thead>
				<tr
					><td></td><th scope="col">{m.ui_landing_in_a_tracker()}</th><th scope="col"
						>{m.ui_landing_in_the_repository()}</th
					></tr
				>
			</thead>
			<tbody>
				{#each MOMENTS as row, i (i)}
					<tr>
						<th scope="row">{row.when()}</th>
						<td data-label={m.ui_landing_in_a_tracker()}>{row.tracker()}</td>
						<td data-label={m.ui_landing_in_the_repository()}>{row.repo()}</td>
					</tr>
				{/each}
			</tbody>
		</table>
		<div class="mcp">
			<h3>{m.ui_landing_doesnt_an_mcp_link_to()}</h3>
			<p>
				{m.ui_landing_it_lets_an_agent_reach()}
			</p>
			<p>
				{m.ui_landing_even_when_it_works_a()}
			</p>
		</div>
		<figure class="quote">
			<blockquote>
				<p>
					{m.ui_landing_i_found_that_legacy_backlog()}
				</p>
			</blockquote>
			<figcaption>{m.ui_about_nick_whiteley_founder()}</figcaption>
		</figure>
	</section>

	<section class="reads" id="how">
		<h2>{m.ui_landing_project_magic_is_how_you()}</h2>
		<div>
			<p>
				{m.ui_landing_five_agents_on_five_branches()}
			</p>
			<p>
				{m.ui_landing_project_magic_reads_them_all()}
			</p>
			<p>
				{m.ui_landing_whatever_you_change_here_such()}
			</p>
			<p>
				{m.ui_landing_nothing_is_locked_in_stop()}
			</p>
			<p>
				<a href="/demo/github/blob/main/backlog.md">{m.ui_landing_read_the_demos_backlog_file()}</a>
			</p>
		</div>
	</section>

	<section class="steps" id="start">
		<h2>{m.ui_landing_getting_started()}</h2>
		<ol>
			<li>
				<h3>{m.ui_team_connect_github()}</h3>
				<p>
					{m.ui_landing_sign_in_name_your_team()}
				</p>
			</li>
			<li>
				<h3>{m.ui_landing_your_agents_are_told_how()}</h3>
				{#snippet backlog()}<code>{m.ui_about_backlog_md()}</code>{/snippet}
				{#snippet agents()}<code>{m.ui_landing_agents_md()}</code>{/snippet}
				{#snippet claude()}<code>{m.ui_landing_claude_md()}</code>{/snippet}
				<p><Words message={m.ui_landing_adds} parts={{ backlog, agents, claude }} /></p>
			</li>
			<li>
				<h3>{m.ui_landing_let_the_agents_work()}</h3>
				<p>
					{m.ui_landing_project_magic_follows_each_push()}
				</p>
			</li>
		</ol>
	</section>

	<section class="trust" id="trust">
		<h2>{m.ui_landing_what_it_reads_writes_and()}</h2>
		<dl>
			<dt>{m.ui_landing_reads()}</dt>
			<dd>
				{m.ui_landing_only_the_repositories_you_choose()}
			</dd>
			<dt>{m.ui_landing_writes()}</dt>
			<dd>
				{m.ui_landing_the_edits_you_make_as()}
			</dd>
			<dt>{m.ui_landing_keeps()}</dt>
			<dd>
				{m.ui_landing_a_copy_of_those_files()}
			</dd>
			<dt>{m.ui_landing_ai()}</dt>
			<dd>
				{m.ui_landing_asking_a_question_and_suggesting()}
			</dd>
		</dl>
	</section>

	<section class="last">
		<div>
			<h2>{m.ui_landing_pricing()}</h2>
			{#snippet contact()}<a href="mailto:{CONTACT}">{m.ui_landing_tell_us()}</a>{/snippet}
			<p><Words message={m.ui_landing_free_tier} parts={{ contact }} /></p>
		</div>
		<div id="self-host">
			<h2>{m.ui_landing_or_run_your_own_copy()}</h2>
			<p>
				{m.ui_landing_project_magic_is_open_source()}
			</p>
			{#snippet guide()}<a href="{REPO}#setting-up">{m.ui_landing_read_the_setup_guide()}</a
				>{/snippet}
			{#snippet source()}<a href={REPO}>{m.ui_landing_see_the_source_on_github()}</a>{/snippet}
			<p><Words message={m.ui_landing_guide_or_source} parts={{ guide, source }} /></p>
		</div>
	</section>
</PublicPage>

<style>
	.hero {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(0, 1.05fr);
		gap: 3.5rem;
		align-items: start;
		padding: 2.5rem 0 4.5rem;
	}
	h1 {
		font-size: clamp(34px, 4.4vw, 52px);
		line-height: 1.08;
		letter-spacing: -0.02em;
		margin-top: 1.5rem;
	}
	.lede {
		font: 19px/1.6 var(--serif);
		color: var(--text-2);
		margin: 1.3rem 0 1.6rem;
	}
	.ctas {
		display: flex;
		gap: 0.75rem;
		flex-wrap: wrap;
	}
	.ctas .button {
		padding: 0.55rem 1rem;
		font-size: 14px;
	}
	.note {
		font-size: 14px;
		margin: 0.7rem 0 0;
	}
	h2 {
		font-size: 30px;
		line-height: 1.2;
		margin-bottom: 0.7rem;
	}
	.pair > div p,
	.why .mcp p,
	.reads p,
	.steps p,
	.trust dd,
	.last p {
		font: 17px/1.65 var(--serif);
		color: var(--text-2);
	}
	figure {
		margin: 0;
	}
	figcaption {
		font-size: 14px;
		color: var(--text-3);
		margin-top: 0.8rem;
	}
	.diff {
		border: 1px solid var(--line-strong);
		border-radius: 12px;
		background: var(--surface);
		overflow: hidden;
	}
	.message {
		font: 18px/1.3 var(--serif);
		margin: 0;
		padding: 0.9rem 1.1rem;
	}
	.file {
		font: 12.5px var(--mono);
		color: var(--text-2);
		background: var(--surface-2);
		margin: 0;
		padding: 0.5rem 1.1rem;
	}
	pre {
		margin: 0;
		padding: 0.7rem 0;
		font: 12.5px/1.7 var(--mono);
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
	pre span {
		display: block;
		padding: 0 1.1rem 0 calc(1.1rem + 2ch);
		text-indent: -2ch;
	}
	pre .add {
		background: var(--add-bg);
	}
	pre .del {
		background: var(--del-bg);
	}
	.why,
	.reads {
		border-top: 1px solid var(--line);
		padding: 3.5rem 0;
	}
	.pair {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(0, 1.05fr);
		gap: 3.5rem;
		align-items: start;
		margin-bottom: 2.5rem;
	}
	.pair p:first-child {
		margin-top: 0;
	}
	.mcp {
		max-width: 44rem;
		margin-top: 2.5rem;
	}
	.mcp h3 {
		font-size: 22px;
		margin-bottom: 0.5rem;
	}
	table {
		width: 100%;
		border-collapse: collapse;
		table-layout: fixed;
	}
	th,
	td {
		text-align: left;
		vertical-align: top;
		padding: 0.85rem 1.5rem 0.85rem 0;
		border-bottom: 1px solid var(--line);
		font: 16px/1.5 var(--serif);
	}
	thead th {
		font: 600 14px var(--sans);
	}
	tbody th {
		font-size: 18px;
	}
	tbody td:nth-child(2) {
		color: var(--text-3);
	}
	.quote {
		max-width: 44rem;
		margin-top: 2.5rem;
	}
	blockquote {
		margin: 0;
	}
	blockquote p {
		font: italic 20px/1.55 var(--serif);
		margin: 0;
	}
	.reads {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(0, 1.6fr);
		gap: 3.5rem;
		align-items: start;
	}
	.reads p:first-child {
		margin-top: 0;
	}
	.steps,
	.trust,
	.last {
		border-top: 1px solid var(--line);
		padding: 3rem 0;
	}
	.steps ol {
		list-style: none;
		padding: 0;
		margin: 1rem 0 0;
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 2.5rem;
		counter-reset: step;
	}
	.steps h3 {
		font-size: 20px;
		margin-bottom: 0.4rem;
		counter-increment: step;
	}
	.steps h3::before {
		content: counter(step) '. ';
	}
	.trust dl {
		display: grid;
		grid-template-columns: 8rem minmax(0, 1fr);
		gap: 0.8rem 2rem;
		max-width: 56rem;
		margin: 1rem 0 0;
	}
	.trust dt {
		font-size: 15px;
		font-weight: 600;
		padding-top: 0.25rem;
	}
	.trust dd {
		margin: 0;
	}
	.last {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 2.5rem 3.5rem;
	}
	@media (max-width: 900px) {
		.hero,
		.pair,
		.reads,
		.steps ol,
		.last {
			grid-template-columns: minmax(0, 1fr);
			gap: 1.5rem;
		}
		.hero {
			padding: 0.5rem 0 3rem;
			gap: 2rem;
		}
		h1 {
			margin-top: 0.5rem;
		}
		h2 {
			font-size: 26px;
		}
		.why,
		.reads {
			padding: 2.5rem 0;
		}
		/* Each moment becomes a short list: its name, then both ways under their own label. */
		thead {
			display: none;
		}
		table,
		tbody,
		tr,
		th,
		td {
			display: block;
		}
		tr {
			border-bottom: 1px solid var(--line);
			padding: 1rem 0;
		}
		th,
		td {
			border: 0;
			padding: 0.3rem 0 0;
		}
		td::before {
			content: attr(data-label);
			display: block;
			font: 600 13px var(--sans);
		}
		.trust dl {
			grid-template-columns: minmax(0, 1fr);
			gap: 0.2rem;
		}
		.trust dd {
			margin-bottom: 0.8rem;
		}
	}
</style>
