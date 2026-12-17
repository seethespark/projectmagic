<script lang="ts">
	import type { SignupMode } from '#lib/core/tenants.ts';
	import { CONTACT, REPO } from '#lib/site.ts';
	import PublicPage from './PublicPage.svelte';
	import Shot from './Shot.svelte';

	let { signup }: { signup: SignupMode } = $props();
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
	<title>Project Magic: follow the software your AI agents are building</title>
	<meta
		name="description"
		content="For people whose software is built by AI agents. The backlog and the plan live in each repository, beside the code. Project Magic reads every branch and shows what is in progress, what has stalled and what is waiting on you."
	/>
</svelte:head>

<PublicPage>
	<section class="hero">
		<div>
			<h1>One version of the truth, for software products</h1>
			<p class="lede">
				For people with AI agents building their software, and more going on than they can follow.
				Agents keep the backlog and the plan in each repository, beside the code. Project Magic
				reads every branch and shows what is in progress, what has stalled and what is waiting on
				you.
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

	<section class="story" id="how">
		<div class="text">
			<h2>The backlog is a file in your repository</h2>
			<p>
				An item is a few lines of markdown. Agents read it in their checkout and change it in the
				same commit as the code, so there is no ticket to update afterwards. It has a history, a
				diff and an author, as the code does.
			</p>
			<p><a href="/demo/github/blob/main/backlog.md">Read the demo’s whole backlog file</a></p>
		</div>
		<pre><code
				>### AW12 ★ Invoices as PDF — MONEY
**Status:** todo · **Size:** M · **For:** agent.claude

Business customers ask support for an invoice about ten times a week. Give each order a numbered PDF on its page, and attach it to the receipt.</code
			></pre>
	</section>

	<section class="story wide">
		<div class="text">
			<h2>Every branch is read, not only main</h2>
			<p>
				Here main still says that item is todo. The agent’s branch says it has started, and records
				a decision. Project Magic shows you both before anything is merged.
			</p>
		</div>
		<Shot
			name="item"
			framed
			href="/demo/acme/i/AW12"
			alt="The item Invoices as PDF, in progress because a branch shows work under way, with the lines its branch has changed in the backlog."
		/>
	</section>

	<section class="story wide">
		<div class="text">
			<h2>The board moves when the work does</h2>
			<p>
				A status comes from the files, the branches and the pull requests, so it stays right without
				anyone tidying it. When you do drag a card or edit an item, the change is saved to the
				repository as a commit by you.
			</p>
		</div>
		<Shot
			name="board"
			framed
			href="/demo/acme/board"
			alt="The board, with a card in progress, one stalled for four days, one blocked on an accountant’s answer, one in review and two built and waiting for a check."
		/>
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
				until someone merges it. Connecting a repository also adds the starter files above, once;
				what you already have isn’t changed, apart from a section added to your agents’
				instructions.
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
	.story p,
	.steps p,
	.trust dd,
	.last p {
		font: 17px/1.65 var(--serif);
		color: var(--text-2);
	}
	.story {
		padding: 0 0 4.5rem;
	}
	.story:not(.wide) {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(0, 1.05fr);
		gap: 3.5rem;
		align-items: center;
	}
	.wide .text {
		max-width: 42rem;
		margin-bottom: 1.5rem;
	}
	pre {
		margin: 0;
		background: var(--surface-2);
		border-radius: var(--radius);
		padding: 1.2rem 1.4rem;
		font: 13px/1.7 var(--mono);
		white-space: pre-wrap;
		overflow-wrap: anywhere;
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
		.story:not(.wide),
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
		.story {
			padding-bottom: 3rem;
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
