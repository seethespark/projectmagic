<script lang="ts">
	import { say } from '#lib/text.ts';
	import { page } from '$app/state';

	let { data, form } = $props();
</script>

<svelte:head><title>Settings · Project Magic</title></svelte:head>

<div class="admin">
	<h1>Your settings</h1>
	{#if form?.done}<p class="flash" role="status">{form.done}</p>{/if}
	{#if form?.problem}<p class="flash error" role="alert">{say(form.problem)}</p>{/if}

	<section>
		<h2>Your account</h2>
		{#if data.loginEmail}
			<p>
				<b>{data.login}</b>, signed in by email as <b>{data.loginEmail}</b>. Your team’s admins see
				this address.
			</p>
		{:else}
			<p>Signed in with GitHub as <code>@{data.login}</code>.</p>
		{/if}
	</section>

	{#if data.email}
		<section id="email">
			<h2>Daily email</h2>
			{#if form?.emailDone}<p class="flash" role="status">{form.emailDone}</p>{/if}
			{#if form?.emailReason}<p class="flash error" role="alert">{form.emailReason}</p>{/if}
			<p class="muted">
				What is built or blocked and waiting on a person, in every project you can open, and
				anything that needs you yourself: edits held until you sign in to GitHub again, an
				invitation, or a fault in a team you run. It is sent each morning, only when there is
				something to say. Your address is used for nothing else, and isn’t shown to your team.
			</p>
			{#if data.email.email}
				<p>
					{#if data.email.confirmed}
						It is <b>{data.email.digest ? 'on' : 'off'}</b> for <b>{data.email.email}</b>.
					{:else if data.email.problem}
						<b>{data.email.email}</b>: {data.email.problem}
					{:else}
						<b>{data.email.email}</b> isn’t confirmed yet. Open the link in the email sent to it.
					{/if}
				</p>
				<div class="buttons">
					{#if data.email.confirmed}
						<form method="POST" action="?/emailDigest">
							<input type="hidden" name="on" value={data.email.digest ? '0' : '1'} />
							<button class="button">Turn it {data.email.digest ? 'off' : 'on'}</button>
						</form>
					{:else if !data.email.problem}
						<form method="POST" action="?/email">
							<input type="hidden" name="email" value={data.email.email} />
							<button class="button">Send the link again</button>
						</form>
					{/if}
					<form method="POST" action="?/emailRemove">
						<button class="button">Remove the address</button>
					</form>
				</div>
			{/if}
			<form method="POST" action="?/email" class="form">
				<label
					><span>{data.email.email ? 'Use another address' : 'Email address'}</span><input
						type="email"
						name="email"
						autocomplete="email"
						maxlength="254"
						value={form?.typed ?? ''}
						required
					/></label
				>
				<button class="button">Send a link to confirm it</button>
			</form>
		</section>
	{/if}

	{#if data.slack && (data.slack.canLink || data.slack.links.length)}
		<section id="slack">
			<h2>Slack</h2>
			{#if form?.slackDone}<p class="flash" role="status">{form.slackDone}</p>{/if}
			{#if form?.slackReason}<p class="flash error" role="alert">{form.slackReason}</p>{/if}
			{#if page.url.searchParams.get('slack') === 'linked'}
				<p class="flash" role="status">
					Your Slack account is linked. The daily message starts tomorrow.
				</p>
			{/if}
			<p class="muted">
				The daily email's content as a direct message from Project Magic in Slack, for the teams
				that connected that workspace. Only you see it. You link your account by signing in with
				Slack.
			</p>
			{#each data.slack.links as l (l.team)}
				<p>It is <b>{l.digest ? 'on' : 'off'}</b> in <b>{l.workspace}</b>.</p>
				<div class="buttons">
					<form method="POST" action="?/slackDigest">
						<input type="hidden" name="team" value={l.team} />
						<input type="hidden" name="on" value={l.digest ? '0' : '1'} />
						<button class="button">Turn it {l.digest ? 'off' : 'on'}</button>
					</form>
					<form method="POST" action="?/slackUnlink">
						<input type="hidden" name="team" value={l.team} />
						<button class="button">Unlink</button>
					</form>
				</div>
			{/each}
			{#if data.slack.canLink}
				<form method="POST" action="?/slackLink">
					<button class="button"
						>{data.slack.links.length
							? 'Link another workspace'
							: 'Link your Slack account'}</button
					>
				</form>
			{/if}
		</section>
	{/if}

	{#if page.data.ai}
		<section>
			<h2>Inferred statuses</h2>
			<p class="muted">
				For an item with no meta line, a model can propose a status. They are
				<b>{page.data.ai.optedOut ? 'hidden' : 'shown'}</b> in your views. This is your choice alone.
			</p>
			<form method="POST" action="/settings/ai">
				<input type="hidden" name="optOut" value={page.data.ai.optedOut ? '0' : '1'} />
				<input type="hidden" name="back" value="/settings" />
				<button class="button">{page.data.ai.optedOut ? 'Show' : 'Hide'} inferred statuses</button>
			</form>
		</section>
	{/if}

	<section>
		<h2>Batch edits</h2>
		<p class="muted">
			Hold your edits in a project and save them together as one commit, instead of one commit each.
			They are <b>{data.batchEdits ? 'on' : 'off'}</b> for you, in projects that allow them (<code
				>batch_edits</code
			>
			in <code>.projectmagic.yml</code>). While edits are unsaved, a bar on the project page counts
			them and saves them.
		</p>
		<form method="POST" action="/settings/batch">
			<input type="hidden" name="on" value={data.batchEdits ? '0' : '1'} />
			<input type="hidden" name="back" value="/settings" />
			<button class="button">Turn batch edits {data.batchEdits ? 'off' : 'on'}</button>
		</form>
	</section>

	<section>
		<h2>Your teams</h2>
		{#if data.tenants.length}
			<table class="data">
				<tbody>
					{#each data.tenants as t (t.id)}
						<tr>
							<td><b>{t.name}</b> <span class="muted small">{t.role}</span></td>
							<td>
								<form method="POST" action="?/leave">
									<input type="hidden" name="tenant" value={t.id} />
									<button class="button danger">Leave</button>
								</form>
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		{:else}
			<p class="muted">
				You are not in a team. <a href="/welcome">Create one or accept an invitation</a>.
			</p>
		{/if}
	</section>

	<form method="POST" action="?/delete" class="panel danger form">
		<h2>Delete your account</h2>
		<p>
			Removes you from every team, erases your stored GitHub sign-in and deletes your account. Your
			edits stay in the repositories and in each project's edit history, without your name. You
			cannot do this while you are the only admin of a team.
		</p>
		<label
			><span>Type <code>{data.login}</code> to confirm</span><input
				type="text"
				name="login"
				autocomplete="off"
				required
			/></label
		>
		<button class="button danger">Delete my account</button>
	</form>
</div>

<style>
	.buttons {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		margin-bottom: 1.2rem;
	}
</style>
