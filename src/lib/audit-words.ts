// The audit pages' actions in plain words (PM81): "Created the team", not `tenant.created`. Shared
// by the team Audit page and the team overview's recent actions. An action with no words yet keeps
// its code; audit-words.test.ts reads spec.md §17.9's list and proves every action there has words.
import { m } from '#lib/text.ts';

type Words = (inputs?: Record<string, unknown>) => string;

const WORDS: Record<string, Words> = {
	'tenant.created': m.audit_action_tenant_created,
	'tenant.migrated': m.audit_action_tenant_migrated,
	'tenant.settings': m.audit_action_tenant_settings,
	'tenant.slack.set': m.audit_action_tenant_slack_set,
	'tenant.slack.removed': m.audit_action_tenant_slack_removed,
	'tenant.slack_app.added': m.audit_action_tenant_slack_app_added,
	'tenant.slack_app.removed': m.audit_action_tenant_slack_app_removed,
	'tenant.join_by_github': m.audit_action_tenant_join_by_github,
	'tenant.email_members': m.audit_action_tenant_email_members,
	'tenant.approve': m.audit_action_tenant_approve,
	'tenant.suspend': m.audit_action_tenant_suspend,
	'tenant.restore': m.audit_action_tenant_restore,
	'tenant.delete': m.audit_action_tenant_delete,
	'tenant.undelete': m.audit_action_tenant_undelete,
	'tenant.tier_override': m.audit_action_tenant_tier_override,
	'tenant.quota_override': m.audit_action_tenant_quota_override,
	'tenant.quota_override_removed': m.audit_action_tenant_quota_override_removed,
	'tenant.flag_override': m.audit_action_tenant_flag_override,
	'tenant.token.created': m.audit_action_tenant_token_created,
	'tenant.token.revoked': m.audit_action_tenant_token_revoked,
	'member.joined': m.audit_action_member_joined,
	'member.left': m.audit_action_member_left,
	'member.removed': m.audit_action_member_removed,
	'member.role': m.audit_action_member_role,
	'invitation.sent': m.audit_action_invitation_sent,
	'invitation.revoked': m.audit_action_invitation_revoked,
	'access.mode': m.audit_action_access_mode,
	'access.role': m.audit_action_access_role,
	'installation.connected': m.audit_action_installation_connected,
	'installation.disconnected': m.audit_action_installation_disconnected,
	'installation.uninstalled': m.audit_action_installation_uninstalled,
	'support.opened': m.audit_action_support_opened,
	'support.ended': m.audit_action_support_ended,
	'billing.checkout': m.audit_action_billing_checkout,
	'billing.tier': m.audit_action_billing_tier,
	'billing.cancelled': m.audit_action_billing_cancelled,
	'billing.reconcile_failed': m.audit_action_billing_reconcile_failed,
	'edits.approve': m.audit_action_edits_approve,
	'user.disabled': m.audit_action_user_disabled,
	'user.enabled': m.audit_action_user_enabled,
	'platform.signup': m.audit_action_platform_signup,
	'platform.default_tier': m.audit_action_platform_default_tier,
	'tier.created': m.audit_action_tier_created,
	'tier.updated': m.audit_action_tier_updated,
	'tier.moved': m.audit_action_tier_moved,
	'tier.quota': m.audit_action_tier_quota,
	'price.set': m.audit_action_price_set,
	'price.off': m.audit_action_price_off,
	'flag.updated': m.audit_action_flag_updated
};

/** The action in the reader's words, or its code when it has none. A support session says why. */
export function auditAction(action: string, data?: unknown): string {
	const words = WORDS[action];
	if (!words) return action;
	if (action === 'support.opened') {
		const reason = data && typeof data === 'object' ? (data as { reason?: unknown }).reason : null;
		if (typeof reason === 'string' && reason)
			return m.audit_action_support_opened_reason({ reason });
	}
	return words();
}
