<script lang="ts">
	import EmailPrompt from '#lib/components/EmailPrompt.svelte';
	import { lookAgain } from '#lib/background-refresh.svelte.ts';
	import { ago, plural } from '#lib/format.ts';

	let { data, form } = $props();
	const reading = $derived(data.repos.filter((r) => r.read === 'reading').length);
	const ready = $derived(data.repos.filter((r) => r.read === 'done').length);
	lookAgain(() => (reading || data.adding ? data.repos : null));
</script>

<svelte:head><title>Installations · Project Magic</title></svelte:head>

<p class="muted">
	Each GitHub account (a person or an organisation) that Project Magic is installed on. Its
	repositories become this team's projects.
</p>

<EmailPrompt prompt={data.email} />
{#if data.ok}<p class="flash" role="status">{data.ok}</p>{/if}
{#if reading}
	<p role="status">Reading {plural(reading, 'repository', 'repositories')} for the first time…</p>
{:else if data.ok && ready}
	<p role="status">
		{plural(ready, 'repository is', 'repositories are')} ready.
		<a href="/">Open the Overview</a>{#if data.slackOff}, or
			<a href="/tenant/settings#slack">send a daily digest to your team’s Slack</a>{/if}.
	</p>
{/if}
{#if data.error}<p class="flash error" role="alert">{data.error}</p>{/if}
{#if form?.done}<p class="flash" role="status">{form.done}</p>{/if}
{#if form?.reason}<p class="flash error" role="alert">{form.reason}</p>{/if}

{#if data.installations.length}
	<table class="data">
		<thead>
			<tr><th>Account</th><th>Repositories</th><th>Projects</th><th>Connected</th><th></th></tr>
		</thead>
		<tbody>
			{#each data.installations as i (i.id)}
				<tr>
					<td>
						<b>{i.accountLogin}</b>
						<span class="muted small">{i.accountType === 'User' ? 'personal' : 'organisation'}</span
						>
						{#if i.suspendedAt}<span class="pill suspended">suspended on GitHub</span>{/if}
					</td>
					<td>{i.repositorySelection === 'all' ? 'all' : 'selected'}</td>
					<td>{i.projects}</td>
					<td class="muted">{i.claimedAt ? ago(i.claimedAt, Date.now()) : ''}</td>
					<td>
						<form method="POST" action="?/disconnect" class="disconnect">
							<input type="hidden" name="installation" value={i.id} />
							<label class="small"
								><input type="checkbox" name="uninstall" /> also uninstall the App on GitHub</label
							>
							<button class="button danger">Disconnect</button>
						</form>
					</td>
				</tr>
			{/each}
		</tbody>
	</table>
{:else}
	<p><strong>Nothing is connected yet.</strong> Start with <em>Connect GitHub</em> below.</p>
{/if}

{#if data.repos.length}
	<section>
		<h2>Repositories</h2>
		{#if data.projectLimit !== null}
			<p class="muted small">
				Your plan syncs {data.projectLimit} project{data.projectLimit === 1 ? '' : 's'}. Pinned ones
				are kept first, then the oldest; the rest are listed here as over the plan and not synced.
			</p>
		{/if}
		<table class="data">
			<tbody>
				{#each data.repos as r (r.id)}
					<tr>
						<td>{r.name}</td>
						<td
							>{#if r.over}<span class="pill suspended">over the plan: not synced</span
								>{:else if r.pinned}<span class="pill active">pinned</span>{/if}
							{#if r.read === 'reading'}<span class="muted small">reading…</span>
							{:else if r.read === 'failed'}<span class="muted small">couldn’t be read yet</span
								>{/if}</td
						>
						<td>
							{#if data.projectLimit !== null}
								<form method="POST" action="?/pin">
									<input type="hidden" name="project" value={r.id} />
									<input type="hidden" name="pinned" value={r.pinned ? '0' : '1'} />
									<button class="button"
										>{r.pinned ? 'Unpin' : r.over ? 'Sync this one' : 'Pin'}</button
									>
								</form>
							{/if}
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</section>
{/if}

<section class="panel">
	<h2>Connect GitHub</h2>
	<p>
		This takes you to GitHub to choose the account and the repositories, then brings you back. You
		need to own the account, or be an owner of the organisation.
	</p>
	<form method="POST" action="/tenant/installations/connect">
		<button class="button primary">Install on a GitHub account</button>
	</form>
	{#if data.existing.length}
		<h3>Already installed, not yet connected</h3>
		<p class="muted small">Installations you control that no team has claimed.</p>
		{#each data.existing as e (e.id)}
			<form method="POST" action="/tenant/installations/claim" class="inline">
				<input type="hidden" name="installation" value={e.id} />
				<span>{e.accountLogin}</span>
				<button class="button">Connect</button>
			</form>
		{/each}
	{/if}
	{#if data.reauth}
		<p class="muted small">
			Your GitHub sign-in has expired, so existing installations can't be listed.
			<a href="/auth/github?next=/tenant/installations">Sign in again</a>.
		</p>
	{/if}
</section>

<style>
	.disconnect {
		display: flex;
		flex-direction: column;
		gap: 0.3rem;
		align-items: flex-start;
	}
	.inline {
		display: flex;
		gap: 0.6rem;
		align-items: center;
	}
</style>
