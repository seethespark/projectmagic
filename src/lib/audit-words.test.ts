import { describe, expect, it } from 'vitest';
import { auditAction } from './audit-words.ts';

// Every action in spec.md §17.9's list, plus the other team-scoped ones the audit log can hold.
const ACTIONS = [
	'tenant.created',
	'tenant.migrated',
	'tenant.settings',
	'tenant.slack.set',
	'tenant.slack.removed',
	'tenant.slack_app.added',
	'tenant.slack_app.removed',
	'tenant.join_by_github',
	'tenant.email_members',
	'tenant.approve',
	'tenant.suspend',
	'tenant.restore',
	'tenant.delete',
	'tenant.undelete',
	'tenant.tier_override',
	'tenant.quota_override',
	'tenant.quota_override_removed',
	'tenant.flag_override',
	'member.joined',
	'member.left',
	'member.removed',
	'member.role',
	'invitation.sent',
	'invitation.revoked',
	'access.mode',
	'access.role',
	'installation.connected',
	'installation.disconnected',
	'installation.uninstalled',
	'support.opened',
	'support.ended',
	'billing.checkout',
	'billing.tier',
	'billing.cancelled',
	'billing.reconcile_failed',
	'edits.approve',
	'user.disabled',
	'user.enabled',
	'platform.signup',
	'platform.default_tier',
	'tier.created',
	'tier.updated',
	'tier.moved',
	'tier.quota',
	'price.set',
	'price.off',
	'flag.updated'
];

describe('audit actions in words (PM81)', () => {
	it.each(ACTIONS)('%s has words, not its code', (action) => {
		expect(auditAction(action)).not.toBe(action);
	});

	it('an unknown action keeps its code', () => {
		expect(auditAction('something.new')).toBe('something.new');
	});

	it('a support session says why', () => {
		expect(auditAction('support.opened', { reason: 'cannot sync', minutes: 60 })).toContain(
			'cannot sync'
		);
		expect(auditAction('support.opened', null)).not.toContain('{reason}');
	});
});
