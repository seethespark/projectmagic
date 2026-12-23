<script lang="ts">
	import Words from '#lib/components/Words.svelte';
	import { m, say } from '#lib/text.ts';
	import { page } from '$app/state';

	let { data, form } = $props();
	// Bound, so that what is typed before the page is ready is kept (BUG29).
	let typed = $derived(form?.typed ?? '');
	// Names in code, the same in every language.
	const SETTING = 'batch_edits';
	const FILE = '.projectmagic.yml';
</script>

{#snippet team()}<b>{data.agents?.team}</b>{/snippet}
{#snippet login()}<b>{data.login}</b>{/snippet}
{#snippet loginEmail()}<b>{data.loginEmail}</b>{/snippet}
{#snippet handle()}<code>@{data.login}</code>{/snippet}
{#snippet address()}<b>{data.email?.email}</b>{/snippet}
{#snippet setting()}<code>{SETTING}</code>{/snippet}
{#snippet file()}<code>{FILE}</code>{/snippet}
{#snippet welcome()}<a href="/welcome">{m.ui_settings_create_one_or_accept_an()}</a>{/snippet}
{#snippet login_code()}<code>{data.login}</code>{/snippet}

<svelte:head><title>{m.ui_settings_settings_project_magic()}</title></svelte:head>

<div class="admin">
	<h1>{m.ui_settings_your_settings()}</h1>
	{#if form?.done}<p class="flash" role="status">{form.done}</p>{/if}
	{#if form?.problem}<p class="flash error" role="alert">{say(form.problem)}</p>{/if}

	<section>
		<h2>{m.ui_settings_your_account()}</h2>
		{#if data.loginEmail}
			<p>
				<Words message={m.settings_signed_in_by_email} parts={{ name: login, email: loginEmail }} />
			</p>
		{:else}
			<p><Words message={m.settings_signed_in_with_github} parts={{ name: handle }} /></p>
		{/if}
	</section>

	{#if data.email}
		<section id="email">
			<h2>{m.ui_settings_daily_email()}</h2>
			{#if form?.emailDone}<p class="flash" role="status">{form.emailDone}</p>{/if}
			{#if form?.emailReason}<p class="flash error" role="alert">{form.emailReason}</p>{/if}
			<p class="muted">
				{m.ui_settings_what_is_built_or_blocked()}
			</p>
			{#if data.email.email}
				<p>
					{#if data.email.confirmed}
						{#snippet state()}<b>{data.email?.digest ? m.words_on() : m.words_off()}</b>{/snippet}
						<Words message={m.settings_email_state} parts={{ state, email: address }} />
					{:else if data.email.problem}
						<Words
							message={m.settings_email_problem}
							values={{ problem: data.email.problem }}
							parts={{ email: address }}
						/>
					{:else}
						<Words message={m.settings_email_unconfirmed} parts={{ email: address }} />
					{/if}
				</p>
				<div class="buttons">
					{#if data.email.confirmed}
						<form method="POST" action="?/emailDigest">
							<input type="hidden" name="on" value={data.email.digest ? '0' : '1'} />
							<button class="button"
								>{data.email.digest ? m.words_turn_off() : m.words_turn_on()}</button
							>
						</form>
					{:else if !data.email.problem}
						<form method="POST" action="?/email">
							<input type="hidden" name="email" value={data.email.email} />
							<button class="button">{m.ui_settings_send_the_link_again()}</button>
						</form>
					{/if}
					<form method="POST" action="?/emailRemove">
						<button class="button">{m.ui_settings_remove_the_address()}</button>
					</form>
				</div>
			{/if}
			<form method="POST" action="?/email" class="form">
				<label
					><span
						>{data.email.email
							? m.settings_use_another_address()
							: m.ui_signin_email_address()}</span
					><input
						type="email"
						name="email"
						autocomplete="email"
						maxlength="254"
						bind:value={typed}
						required
					/></label
				>
				<button class="button">{m.ui_settings_send_a_link_to_confirm()}</button>
			</form>
		</section>
	{/if}

	{#if data.slack && (data.slack.canLink || data.slack.links.length)}
		<section id="slack">
			<h2>{m.ui_settings_slack()}</h2>
			{#if form?.slackDone}<p class="flash" role="status">{form.slackDone}</p>{/if}
			{#if form?.slackReason}<p class="flash error" role="alert">{form.slackReason}</p>{/if}
			{#if page.url.searchParams.get('slack') === 'linked'}
				<p class="flash" role="status">
					{m.ui_settings_your_slack_account_is_linked()}
				</p>
			{/if}
			<p class="muted">
				{m.ui_settings_the_daily_emails_content_as()}
			</p>
			{#each data.slack.links as l (l.team)}
				<p>
					{#snippet workspace()}<b>{l.workspace}</b>{/snippet}
					{#snippet state()}<b>{l.digest ? m.words_on() : m.words_off()}</b>{/snippet}
					<Words message={m.settings_slack_state} parts={{ state, workspace }} />
				</p>
				<div class="buttons">
					<form method="POST" action="?/slackDigest">
						<input type="hidden" name="team" value={l.team} />
						<input type="hidden" name="on" value={l.digest ? '0' : '1'} />
						<button class="button">{l.digest ? m.words_turn_off() : m.words_turn_on()}</button>
					</form>
					<form method="POST" action="?/slackUnlink">
						<input type="hidden" name="team" value={l.team} />
						<button class="button">{m.ui_settings_unlink()}</button>
					</form>
				</div>
			{/each}
			{#if data.slack.canLink}
				<form method="POST" action="?/slackLink">
					<button class="button"
						>{data.slack.links.length
							? m.settings_link_another_workspace()
							: m.settings_link_slack()}</button
					>
				</form>
			{/if}
		</section>
	{/if}

	{#if data.agents}
		<section id="agents">
			<h2>{m.access_title()}</h2>
			<p class="muted"><Words message={m.access_intro} parts={{ team }} /></p>
			{#if form?.tokenDone}<p class="flash" role="status">{form.tokenDone}</p>{/if}
			{#if form?.tokenProblem}<p class="flash error" role="alert">{say(form.tokenProblem)}</p>{/if}
			{#if form?.token}
				<div class="flash" role="status">
					<p>{m.access_new_token()}</p>
					<p><code class="wrap">{form.token}</code></p>
					<p>{m.access_command()}</p>
					<p>
						<code class="wrap"
							>{`claude mcp add --transport http projectmagic ${data.agents.url} --header "Authorization: Bearer ${form.token}"`}</code
						>
					</p>
				</div>
			{/if}
			{#if data.agents.tokens.length}
				<table class="data">
					<tbody>
						{#each data.agents.tokens as t (t.id)}
							<tr>
								<td><b>{t.name}</b></td>
								<td class="muted small">
									{m.access_expires({ date: t.expiresAt.slice(0, 10) })}
									{t.lastUsed ? m.access_last_used({ date: t.lastUsed }) : m.access_never_used()}
								</td>
								<td>
									<form method="POST" action="?/tokenRevoke">
										<input type="hidden" name="token" value={t.id} />
										<button class="button danger">{m.access_revoke()}</button>
									</form>
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			{/if}
			<form method="POST" action="?/tokenCreate" class="form">
				<label>{m.access_name_label()} <input name="name" required maxlength="60" /></label>
				<button class="button">{m.access_make()}</button>
			</form>
		</section>
	{/if}

	{#if page.data.ai}
		<section>
			<h2>{m.ui_settings_inferred_statuses()}</h2>
			<p class="muted">
				{#snippet state()}<b>{page.data.ai?.optedOut ? m.words_hidden() : m.words_shown()}</b
					>{/snippet}
				<Words message={m.settings_inferred} parts={{ state }} />
			</p>
			<form method="POST" action="/settings/ai">
				<input type="hidden" name="optOut" value={page.data.ai.optedOut ? '0' : '1'} />
				<input type="hidden" name="back" value="/settings" />
				<button class="button"
					>{page.data.ai.optedOut ? m.settings_show_inferred() : m.settings_hide_inferred()}</button
				>
			</form>
		</section>
	{/if}

	<section>
		<h2>{m.ui_settings_batch_edits()}</h2>
		<p class="muted">
			{#snippet state()}<b>{data.batchEdits ? m.words_on() : m.words_off()}</b>{/snippet}
			<Words message={m.settings_batch} parts={{ state, setting, file }} />
		</p>
		<form method="POST" action="/settings/batch">
			<input type="hidden" name="on" value={data.batchEdits ? '0' : '1'} />
			<input type="hidden" name="back" value="/settings" />
			<button class="button"
				>{data.batchEdits ? m.settings_turn_batch_off() : m.settings_turn_batch_on()}</button
			>
		</form>
	</section>

	<section>
		<h2>{m.ui_settings_your_teams()}</h2>
		{#if data.tenants.length}
			<table class="data">
				<tbody>
					{#each data.tenants as t (t.id)}
						<tr>
							<td><b>{t.name}</b> <span class="muted small">{t.role}</span></td>
							<td>
								<form method="POST" action="?/leave">
									<input type="hidden" name="tenant" value={t.id} />
									<button class="button danger">{m.ui_settings_leave()}</button>
								</form>
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		{:else}
			<p class="muted"><Words message={m.settings_not_in_a_team} parts={{ link: welcome }} /></p>
		{/if}
	</section>

	<form method="POST" action="?/delete" class="panel danger form">
		<h2>{m.ui_settings_delete_your_account()}</h2>
		<p>
			{m.ui_settings_removes_you_from_every_team()}
		</p>
		<label
			><span><Words message={m.words_type_to_confirm} parts={{ text: login_code }} /></span><input
				type="text"
				name="login"
				autocomplete="off"
				required
			/></label
		>
		<button class="button danger">{m.ui_settings_delete_my_account()}</button>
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
