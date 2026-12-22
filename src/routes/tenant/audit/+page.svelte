<script lang="ts">
	import { m } from '#lib/text.ts';
	import { ago } from '#lib/format.ts';

	let { data } = $props();

	// Actions read as plain words (PM81): "Created the team", not `tenant.created`. An action with no
	// words yet keeps its code.
	const words: Record<string, () => string> = {
		'tenant.created': m.audit_action_tenant_created,
		'tenant.settings': m.audit_action_tenant_settings,
		'tenant.slack.set': m.audit_action_tenant_slack_set,
		'tenant.slack.removed': m.audit_action_tenant_slack_removed,
		'tenant.slack_app.added': m.audit_action_tenant_slack_app_added,
		'tenant.slack_app.removed': m.audit_action_tenant_slack_app_removed,
		'tenant.join_by_github': m.audit_action_tenant_join_by_github,
		'tenant.email_members': m.audit_action_tenant_email_members,
		'member.joined': m.audit_action_member_joined,
		'member.left': m.audit_action_member_left,
		'member.removed': m.audit_action_member_removed,
		'member.role': m.audit_action_member_role,
		'invitation.sent': m.audit_action_invitation_sent,
		'invitation.revoked': m.audit_action_invitation_revoked,
		'access.mode': m.audit_action_access_mode,
		'access.role': m.audit_action_access_role,
		'billing.tier': m.audit_action_billing_tier,
		'billing.checkout': m.audit_action_billing_checkout,
		'billing.cancelled': m.audit_action_billing_cancelled,
		'billing.reconcile_failed': m.audit_action_billing_reconcile_failed,
		'support.opened': m.audit_action_support_opened,
		'support.ended': m.audit_action_support_ended,
		'edits.approve': m.audit_action_edits_approve
	};
	const action = (code: string) => words[code]?.() ?? code;
	const target = (t: string | null) =>
		t && t.startsWith('tenant:') ? m.audit_target_the_team() : (t ?? '');
</script>

<svelte:head><title>{m.ui_team_audit_project_magic()}</title></svelte:head>

<p class="muted">
	{m.ui_team_what_this_teams_admins_did()}
</p>

{#if data.rows.length}
	<table class="data">
		<thead
			><tr
				><th>{m.ui_team_when()}</th><th>{m.ui_team_who()}</th><th>{m.ui_team_action()}</th><th
					>{m.ui_team_target()}</th
				></tr
			></thead
		>
		<tbody>
			{#each data.rows as a (a.id)}
				<tr class:support={a.action.startsWith('support.')}>
					<td class="muted" title={a.at}>{ago(a.at, Date.now())}</td>
					<td>{a.actor ?? m.words_the_service()}</td>
					<td
						>{#if words[a.action]}<span>{action(a.action)}</span>{:else}<code>{a.action}</code
							>{/if}</td
					>
					<td class="muted">{target(a.target)}</td>
				</tr>
			{/each}
		</tbody>
	</table>
{:else}
	<p class="muted">{m.ui_team_nothing_yet()}</p>
{/if}

<style>
	.support {
		background: var(--warn-bg);
	}
</style>
