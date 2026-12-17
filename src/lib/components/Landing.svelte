<script lang="ts">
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
			when: 'An agent starts work',
			tracker: 'It calls another system to find out what to do, and hopes the connection is up.',
			repo: 'The backlog is in its checkout, beside the code it is about to change.'
		},
		{
			when: 'It makes a decision',
			tracker: 'The reason stays in a chat, unless someone copies it to the ticket.',
			repo: 'The reason is written in the item, in the commit that acts on it.'
		},
		{
			when: 'You review the work',
			tracker: 'The code is in one place, and what it was meant to do is in another.',
			repo: 'One pull request shows both, and you approve both.'
		},
		{
			when: 'It merges',
			tracker: 'Someone remembers to move the ticket.',
			repo: 'The backlog merges with it.'
		},
		{
			when: 'A release breaks',
			tracker: 'The ticket shows today’s text, whatever it said at the time.',
			repo: 'Check out the tag, and you have the code and the backlog as they stood.'
		}
	];
	const cta = $derived(
		signup === 'open'
			? {
					label: 'Start with GitHub',
					note: 'Sign in with GitHub, name your team, connect your repositories.'
				}
			: signup === 'approval'
				? {
						label: 'Request access with GitHub',
						note: 'Project Magic is in early access: sign in with GitHub and name your team, and we switch it on.'
					}
				: {
						label: 'Sign in with GitHub',
						note: 'For people with a team on Project Magic, or an invitation to one.'
					}
	);
</script>

<svelte:head>
	<title>Project Magic: your backlog, in the repository with your code</title>
	<meta
		name="description"
		content="Keep the backlog in the repository, so agents and people change it in the same commits as the code. Project Magic reads every branch across your repositories and shows what is being built, what has stalled and what needs you."
	/>
</svelte:head>

<PublicPage>
	<section class="hero">
		<div>
			<h1>One version of the truth, for software products</h1>
			<p class="lede">
				Your backlog belongs in the repository, with the code it describes. Agents and people read
				the same files and change them in the same commits, so there is no ticket in another system
				to fall behind.
			</p>
			<p class="ctas">
				<a class="button primary" href="/signin">{cta.label}</a>
				<a class="button" href="/demo">See a demo project</a>
			</p>
			<p class="note muted">{cta.note}</p>
		</div>
		<Shot
			name="overview"
			href="/demo"
			eager
			alt="A project on the overview: how many items have each status, three waiting on you with their pull request and test results, and the branches in flight."
		/>
	</section>

	<section class="why" id="why">
		<h2>A separate tracker is a second copy of the truth</h2>
		<div class="pair">
			<div>
				<p>
					Someone has to keep it in step with the code. That was bearable when a ticket took a week.
					An agent can finish several changes in an hour, and the tracker is soon describing a
					product that no longer exists.
				</p>
				<p>
					In the repository there is nothing to keep in step. The backlog changes in the commit that
					changes the code.
				</p>
			</div>
			<figure class="commit">
				<div class="diff">
					<p class="message">Number invoices in sequence</p>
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
					One commit: the work, the decision behind it, and where the item has got to.
				</figcaption>
			</figure>
		</div>
		<table>
			<thead>
				<tr><td></td><th scope="col">In a tracker</th><th scope="col">In the repository</th></tr>
			</thead>
			<tbody>
				{#each MOMENTS as m (m.when)}
					<tr>
						<th scope="row">{m.when}</th>
						<td data-label="In a tracker">{m.tracker}</td>
						<td data-label="In the repository">{m.repo}</td>
					</tr>
				{/each}
			</tbody>
		</table>
		<div class="mcp">
			<h3>Doesn’t an MCP link to the tracker solve this?</h3>
			<p>
				It lets an agent reach the second copy, while the connection holds. Connections drop and
				sign-ins expire, and then the agent carries on without the backlog, or finishes the work and
				never updates the ticket. A file in the checkout is always there.
			</p>
			<p>
				Even when it works, a ticket has one status for everyone, while five agents are on five
				branches. Updating it is a separate step that isn’t reviewed, merged or reverted with the
				code.
			</p>
		</div>
		<figure class="quote">
			<blockquote>
				<p>
					I found that legacy backlog management tools just couldn’t keep up with the pace of change
					from the AI agents working. I started managing task ordering and design detail inside the
					repo more and more.
				</p>
			</blockquote>
			<figcaption>Nick Whiteley, founder</figcaption>
		</figure>
	</section>

	<section class="reads" id="how">
		<h2>Project Magic is how you read it all</h2>
		<div>
			<p>
				Five agents on five branches means five versions of the backlog, each ahead of main in its
				own way. Add a few repositories and nobody can hold it in their head.
			</p>
			<p>
				Project Magic reads them all and gives you one picture: what is being built, what has
				stalled, and what needs a decision from you.
			</p>
			<p>
				Whatever you change here, such as a priority, an answer or an acceptance, is committed to
				the repository as you. The agents find it where they already look.
			</p>
			<p>
				Nothing is locked in. Stop using Project Magic, and your backlog is still in your
				repository.
			</p>
			<p><a href="/demo/github/blob/main/backlog.md">Read the demo’s backlog file</a></p>
		</div>
	</section>

	<section class="steps" id="start">
		<h2>Getting started</h2>
		<ol>
			<li>
				<h3>Connect GitHub</h3>
				<p>
					Sign in, name your team, and choose the repositories to follow. Colleagues who can see
					them on GitHub can join when they sign in.
				</p>
			</li>
			<li>
				<h3>Your agents are told how</h3>
				<p>
					Project Magic adds a <code>backlog.md</code> if there isn’t one, and instructions for
					agents in <code>AGENTS.md</code> and <code>CLAUDE.md</code>. It does this in one pull
					request, which it merges itself.
				</p>
			</li>
			<li>
				<h3>Let the agents work</h3>
				<p>
					Project Magic follows each push. Accept what is built or send it back, and answer what is
					blocked.
				</p>
			</li>
		</ol>
	</section>

	<section class="trust" id="trust">
		<h2>What it reads, writes and keeps</h2>
		<dl>
			<dt>Reads</dt>
			<dd>
				Only the repositories you choose: the backlog, the plan and the docs, branches, pull
				requests, deployments and test runs.
			</dd>
			<dt>Writes</dt>
			<dd>
				The edits you make, as you, with your own GitHub permissions. They go through a pull request
				that is merged straight away. Where your main branch needs a review first, they wait there
				until someone merges it, or an admin can let Project Magic approve them. Connecting a
				repository also adds the starter files above, once; what you already have isn’t changed,
				apart from a section added to your agents’ instructions.
			</dd>
			<dt>Keeps</dt>
			<dd>
				A copy of those files, which can be rebuilt from GitHub at any time, your GitHub login and
				name, and your GitHub sign-in, encrypted.
			</dd>
			<dt>AI</dt>
			<dd>
				Asking a question, and suggesting a status for an item without one, send item text to a
				model provider. A project can turn suggestions off, and each person can hide them and choose
				not to ask.
			</dd>
		</dl>
	</section>

	<section class="last">
		<div>
			<h2>Pricing</h2>
			<p>
				The Free tier allows 3 members and 3 projects. We intend to charge for larger hosted teams.
				If you need more now, <a href="mailto:{CONTACT}">tell us</a>.
			</p>
		</div>
		<div id="self-host">
			<h2>Or run your own copy</h2>
			<p>
				Project Magic is open source. You need a GitHub App, a Postgres database and somewhere to
				host a SvelteKit app. Setting it up takes under an hour.
			</p>
			<p>
				<a href="{REPO}#setting-up">Read the setup guide</a> or
				<a href={REPO}>see the source on GitHub</a>.
			</p>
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
