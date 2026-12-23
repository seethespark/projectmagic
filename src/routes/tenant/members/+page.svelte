<script lang="ts">
	import { ago } from '#lib/format.ts';
	import { m, say } from '#lib/text.ts';

	let { data, form } = $props();
	const HOW: Record<string, () => string> = {
		signup: m.members_how_signup,
		invited: m.members_how_invited,
		github: m.members_how_github
	};
	const ROLE: Record<string, () => string> = {
		member: m.role_member,
		admin: m.role_admin,
		viewer: m.role_viewer,
		editor: m.role_editor,
		maintainer: m.role_maintainer
	};
</script>

<svelte:head><title>{m.members_title()}</title></svelte:head>

{#if form?.done}<p class="flash" role="status">{form.done}</p>{/if}
{#if form?.link}<p class="flash"><code>{form.link}</code></p>{/if}
{#if form?.problem}<p class="flash error" role="alert">{say(form.problem)}</p>{/if}

<table class="data">
	<thead>
		<tr>
			<th>{m.members_col_person()}</th><th>{m.members_col_role()}</th><th
				>{m.members_col_joined()}</th
			><th>{m.members_col_projects()}</th><th>{m.members_col_last_seen()}</th><th></th>
		</tr>
	</thead>
	<tbody>
		{#each data.members as p (p.userId)}
			<tr>
				<td>
					<b>{p.login}</b>{#if p.name}<span class="muted small">&#32;{p.name}</span>{/if}
					{#if p.email}<br /><span class="muted small"
							>{m.members_no_github({ email: p.email })}</span
						>{/if}
					{#if p.disabled}<span class="pill suspended">{m.members_disabled()}</span>{/if}
					{#if p.userId === data.me}<span class="muted small">&#32;{m.members_you()}</span>{/if}
				</td>
				<td>
					<form method="POST" action="?/role" class="inline">
						<input type="hidden" name="user" value={p.userId} />
						<select
							name="role"
							aria-label={m.members_role_of({ login: p.login })}
							onchange={(e) => e.currentTarget.form?.requestSubmit()}
						>
							<option value="member" selected={p.role === 'member'}>{m.role_member()}</option>
							{#if !p.email}<option value="admin" selected={p.role === 'admin'}
									>{m.role_admin()}</option
								>{/if}
						</select>
						<noscript><button class="button">{m.members_set()}</button></noscript>
					</form>
				</td>
				<td class="muted"
					>{ago(p.joinedAt, Date.now())}<br /><span class="small">{HOW[p.source]?.()}</span></td
				>
				<td>{p.role === 'admin' ? m.members_all_projects() : p.projects}</td>
				<td class="muted">{ago(p.lastSeenAt, Date.now())}</td>
				<td>
					<form method="POST" action="?/remove">
						<input type="hidden" name="user" value={p.userId} />
						<button class="button danger"
							>{p.userId === data.me ? m.members_leave() : m.members_remove()}</button
						>
					</form>
				</td>
			</tr>
		{/each}
	</tbody>
</table>

<section class="panel">
	<h2>{m.members_invite_title()}</h2>
	<p class="muted small">{m.members_invite_intro()}</p>
	<form method="POST" action="?/invite" class="form">
		<label
			><span>{m.members_github_login()}</span><input
				type="text"
				name="login"
				required
				autocomplete="off"
			/></label
		>
		<label>
			<span>{m.members_team_role()}</span>
			<select name="role"
				><option value="member">{m.role_member()}</option><option value="admin"
					>{m.role_admin()}</option
				></select
			>
		</label>
		{#if data.managed && data.projects.length}
			<fieldset>
				<legend class="small muted">{m.members_project_roles()}</legend>
				{#each data.projects as p (p.id)}
					<label class="check">
						<select name="pr_{p.id}" aria-label={m.members_role_on({ project: p.name })}>
							<option value="">{m.members_no_role()}</option>
							<option value="viewer">{m.role_viewer()}</option>
							<option value="editor">{m.role_editor()}</option>
							<option value="maintainer">{m.role_maintainer()}</option>
						</select>
						<span>{p.name}</span>
					</label>
				{/each}
			</fieldset>
		{/if}
		<button class="button primary">{m.members_send_invitation()}</button>
	</form>

	{#if data.byEmail?.on}
		<h3>{m.members_email_title()}</h3>
		<form method="POST" action="?/inviteEmail" class="form">
			<label
				><span>{m.members_email_address()}</span><input
					type="email"
					name="email"
					required
					maxlength="254"
					autocomplete="off"
				/></label
			>
			{#if data.projects.length}
				<fieldset>
					<legend class="small muted">{m.members_email_roles()}</legend>
					{#each data.projects as p (p.id)}
						<label class="check">
							<select name="role_{p.id}" aria-label={m.members_role_on({ project: p.name })}>
								<option value="">{m.members_no_access()}</option>
								<option value="viewer">{m.members_can_look()}</option>
								<option value="editor">{m.members_can_edit()}</option>
							</select>
							<span>{p.name}</span>
						</label>
					{/each}
				</fieldset>
			{/if}
			<button class="button">{m.members_email_invitation()}</button>
		</form>
	{/if}

	{#if data.invitations.length}
		<h3>{m.members_waiting()}</h3>
		<table class="data">
			<tbody>
				{#each data.invitations as i (i.id)}
					<tr>
						<td
							><b>{i.githubLogin ?? i.email}</b>&#32;<span class="muted small"
								>{m.members_as_role({ role: ROLE[i.role]?.() ?? i.role })}</span
							></td
						>
						<td class="muted">{m.members_sent({ when: ago(i.createdAt, Date.now()) })}</td>
						<td>
							<form method="POST" action="?/revoke">
								<input type="hidden" name="id" value={i.id} />
								<button class="button">{m.members_withdraw()}</button>
							</form>
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
	{/if}
</section>

{#if data.tokens.length}
	<section>
		<h2>{m.access_team_title()}</h2>
		<table class="data">
			<tbody>
				{#each data.tokens as t (t.id)}
					<tr>
						<td><b>{t.owner}</b></td>
						<td>{t.name}</td>
						<td class="muted small">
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
	</section>
{/if}

<form method="POST" action="?/github" class="panel form">
	<h2>{m.members_github_title()}</h2>
	<p class="muted small">{m.members_github_intro()}</p>
	<label class="check"
		><input
			type="checkbox"
			name="on"
			checked={data.joinByGithub}
		/>&#32;{m.members_github_allow()}</label
	>
	<button class="button">{m.members_save()}</button>
</form>

{#if data.byEmail}
	<form method="POST" action="?/emailMembers" class="panel form">
		<h2>{m.members_email_people_title()}</h2>
		<p class="muted small">{m.members_email_people_intro()}</p>
		<label class="check"
			><input
				type="checkbox"
				name="on"
				checked={data.byEmail.on}
			/>&#32;{m.members_email_people_allow()}</label
		>
		<button class="button">{m.members_save()}</button>
	</form>
{/if}

<style>
	.inline {
		display: flex;
		gap: 0.4rem;
	}
	fieldset {
		border: 1px solid var(--line);
		border-radius: var(--radius);
		display: flex;
		flex-direction: column;
		gap: 0.4rem;
		width: 100%;
	}
</style>
