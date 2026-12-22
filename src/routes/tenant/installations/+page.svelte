<script lang="ts">
	import Words from '#lib/components/Words.svelte';
	import { m } from '#lib/text.ts';
	import EmailPrompt from '#lib/components/EmailPrompt.svelte';
	import { lookAgain } from '#lib/background-refresh.svelte.ts';
	import { ago } from '#lib/format.ts';

	let { data, form } = $props();
	const reading = $derived(data.repos.filter((r) => r.read === 'reading').length);
	const ready = $derived(data.repos.filter((r) => r.read === 'done').length);
	lookAgain(() => (reading || data.adding ? data.repos : null));
</script>

<svelte:head><title>{m.ui_team_installations_project_magic()}</title></svelte:head>

<p class="muted">
	{m.ui_team_each_github_account_a_person()}
</p>

<EmailPrompt prompt={data.email} />
{#if data.ok}<p class="flash" role="status">{data.ok}</p>{/if}
{#if reading}
	<p role="status">{m.team_reading_repositories({ count: reading })}</p>
{:else if data.ok && ready}
	<p role="status">
		{#snippet overview()}<a href="/">{m.ui_team_open_the_overview()}</a>{/snippet}
		{#snippet digest()}<a href="/tenant/settings#slack">{m.ui_team_send_a_daily_digest_to()}</a
			>{/snippet}
		<Words
			message={data.slackOff ? m.team_repositories_ready_or : m.team_repositories_ready}
			values={{ count: ready }}
			parts={data.slackOff ? { overview, digest } : { overview }}
		/>
	</p>
{/if}
{#if data.error}<p class="flash error" role="alert">{data.error}</p>{/if}
{#if form?.done}<p class="flash" role="status">{form.done}</p>{/if}
{#if form?.reason}<p class="flash error" role="alert">{form.reason}</p>{/if}

{#if data.installations.length}
	<table class="data">
		<thead>
			<tr
				><th>{m.ui_team_account()}</th><th>{m.ui_team_repositories()}</th><th
					>{m.ui_team_projects_2()}</th
				><th>{m.ui_team_connected()}</th><th></th></tr
			>
		</thead>
		<tbody>
			{#each data.installations as i (i.id)}
				<tr>
					<td>
						<b>{i.accountLogin}</b>
						<span class="muted small"
							>{i.accountType === 'User' ? m.team_personal() : m.team_organisation()}</span
						>
						{#if i.suspendedAt}<span class="pill suspended">{m.ui_team_suspended_on_github()}</span
							>{/if}
					</td>
					<td>{i.repositorySelection === 'all' ? m.words_all() : m.words_selected()}</td>
					<td>{i.projects}</td>
					<td class="muted">{i.claimedAt ? ago(i.claimedAt, Date.now()) : ''}</td>
					<td>
						<form method="POST" action="?/disconnect" class="disconnect">
							<input type="hidden" name="installation" value={i.id} />
							<label class="small"
								><input type="checkbox" name="uninstall" /> {m.team_also_uninstall()}</label
							>
							<button class="button danger">{m.ui_team_disconnect()}</button>
						</form>
					</td>
				</tr>
			{/each}
		</tbody>
	</table>
{:else}
	<p>
		<strong>{m.ui_team_nothing_is_connected_yet()}</strong>
		{#snippet button()}<em>{m.ui_team_connect_github()}</em>{/snippet}
		<Words message={m.team_start_with} parts={{ button }} />
	</p>
{/if}

{#if data.repos.length}
	<section>
		<h2>{m.ui_team_repositories()}</h2>
		{#if data.projectLimit !== null}
			<p class="muted small">
				{m.team_plan_syncs({ count: data.projectLimit })}
			</p>
		{/if}
		<table class="data">
			<tbody>
				{#each data.repos as r (r.id)}
					<tr>
						<td>{r.name}</td>
						<td
							>{#if r.over}<span class="pill suspended">{m.ui_team_over_the_plan_not_synced()}</span
								>{:else if r.pinned}<span class="pill active">{m.ui_team_pinned()}</span>{/if}
							{#if r.read === 'reading'}<span class="muted small">{m.ui_team_reading()}</span>
							{:else if r.read === 'failed'}<span class="muted small"
									>{m.ui_team_couldnt_be_read_yet()}</span
								>{/if}</td
						>
						<td>
							{#if data.projectLimit !== null}
								<form method="POST" action="?/pin">
									<input type="hidden" name="project" value={r.id} />
									<input type="hidden" name="pinned" value={r.pinned ? '0' : '1'} />
									<button class="button"
										>{r.pinned
											? m.team_unpin()
											: r.over
												? m.team_sync_this_one()
												: m.team_pin()}</button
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
	<h2>{m.ui_team_connect_github()}</h2>
	<p>
		{m.ui_team_this_takes_you_to_github()}
	</p>
	<form method="POST" action="/tenant/installations/connect">
		<button class="button primary">{m.ui_team_install_on_a_github_account()}</button>
	</form>
	{#if data.existing.length}
		<h3>{m.ui_team_already_installed_not_yet_connected()}</h3>
		<p class="muted small">{m.ui_team_installations_you_control_that_no()}</p>
		{#each data.existing as e (e.id)}
			<form method="POST" action="/tenant/installations/claim" class="inline">
				<input type="hidden" name="installation" value={e.id} />
				<span>{e.accountLogin}</span>
				<button class="button">{m.ui_team_connect()}</button>
			</form>
		{/each}
	{/if}
	{#if data.reauth}
		<p class="muted small">
			{#snippet link()}<a href="/auth/github?next=/tenant/installations"
					>{m.ui_team_sign_in_again()}</a
				>{/snippet}
			<Words message={m.team_sign_in_expired} parts={{ link }} />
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
