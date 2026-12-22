<script lang="ts">
	import { m } from '#lib/text.ts';
	import { goto } from '$app/navigation';

	let { data, form } = $props();
	const FROM: Record<string, () => string> = {
		admin: m.access_from_admin,
		manual: m.access_from_manual,
		github: m.access_from_github,
		default: m.access_from_default
	};
</script>

<svelte:head><title>{m.ui_team_access_project_magic()}</title></svelte:head>

{#if form?.done}<p class="flash" role="status">{form.done}</p>{/if}
{#if form?.reason}<p class="flash error" role="alert">{form.reason}</p>{/if}

<form method="POST" action="?/mode" class="panel form">
	<h2>{m.ui_team_how_project_roles_are_decided()}</h2>
	<label class="check">
		<input type="radio" name="access" value="github" checked={data.access === 'github'} />
		<span>
			<b>{m.ui_team_from_github()}</b>
			{m.access_from_github_explained()}
		</span>
	</label>
	<label class="check">
		<input type="radio" name="access" value="managed" checked={data.access === 'managed'} />
		<span>
			<b>{m.ui_team_managed_here()}</b>
			{m.access_managed_explained()}
		</span>
	</label>
	<label>
		<span>{m.ui_team_with_managed_access_a_project()}</span>
		<select name="default">
			<option value="none" selected={data.defaultRole === 'none'}>{m.ui_team_no_access()}</option>
			<option value="viewer" selected={data.defaultRole === 'viewer'}>{m.ui_team_viewer()}</option>
			<option value="editor" selected={data.defaultRole === 'editor'}>{m.ui_team_editor()}</option>
		</select>
	</label>
	<button class="button primary">{m.ui_team_save()}</button>
</form>

<section>
	<h2>{m.ui_team_roles_on_a_project()}</h2>
	{#if data.project}
		<label class="pick">
			<span class="muted">{m.ui_team_project()}</span>
			<select
				value={data.project.param}
				onchange={(e) => goto(`?project=${encodeURIComponent(e.currentTarget.value)}`)}
			>
				{#each data.projects as p (p.id)}<option value={p.param}>{p.name}</option>{/each}
			</select>
		</label>
		<p class="muted small">
			{m.ui_team_a_role_set_here_beats()}
		</p>
		<p class="small">
			<a href="/p/{data.project.param}/edits">{m.ui_team_edits_that_need_a_review()}</a>
			<span class="muted">{m.ui_team_where_the_main_branch_is()}</span>
		</p>
		<table class="data">
			<thead><tr><th>{m.ui_team_person()}</th><th>{m.ui_team_role()}</th><th></th></tr></thead>
			<tbody>
				{#each data.members as member (member.userId)}
					<tr>
						<td
							><b>{member.login}</b>
							{#if member.tenantRole === 'admin'}<span class="pill">{m.ui_team_admin()}</span>{/if}
							{#if member.byEmail}<span class="muted small">{m.ui_team_no_github_account()}</span
								>{/if}</td
						>
						<td>
							{#if member.source === 'admin'}
								{m.ui_team_maintainer()} <span class="muted small">{m.ui_team_team_admin()}</span>
							{:else}
								<form method="POST" action="?/role&project={data.project.param}" class="inline">
									<input type="hidden" name="project" value={data.project.id} />
									<input type="hidden" name="user" value={member.userId} />
									<select
										name="role"
										aria-label={m.access_role_of({ name: member.login })}
										onchange={(e) => e.currentTarget.form?.requestSubmit()}
									>
										<option value="none" selected={member.role === 'none'}
											>{m.ui_team_no_access()}</option
										>
										<option value="viewer" selected={member.role === 'viewer'}
											>{m.ui_team_viewer()}</option
										>
										<option value="editor" selected={member.role === 'editor' && !member.mayAccept}
											>{m.ui_team_editor()}</option
										>
										{#if member.byEmail}
											<option
												value="editor+accept"
												selected={member.role === 'editor' && member.mayAccept}
												>{m.ui_team_editor_can_accept()}</option
											>
										{:else}
											<option value="maintainer" selected={member.role === 'maintainer'}
												>{m.ui_team_maintainer()}</option
											>
										{/if}
									</select>
									<noscript><button class="button">{m.ui_team_set()}</button></noscript>
									{#if FROM[member.source]}<span class="muted small">{FROM[member.source]()}</span
										>{/if}
								</form>
							{/if}
						</td>
						<td>
							{#if member.source === 'manual'}
								<form method="POST" action="?/role&project={data.project.param}">
									<input type="hidden" name="project" value={data.project.id} />
									<input type="hidden" name="user" value={member.userId} />
									<input type="hidden" name="role" value="inherit" />
									<button class="button">{m.ui_team_clear_override()}</button>
								</form>
							{/if}
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
	{:else}
		<p class="muted">{m.ui_team_no_projects_yet_connect_a()}</p>
	{/if}
</section>

<style>
	.inline {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		align-items: center;
	}
	.inline select {
		max-width: 8.5rem;
	}
	.pick {
		display: flex;
		gap: 0.5rem;
		align-items: center;
	}
</style>
