// What Project Magic sends, and how long a record of each is kept (PM99; docs/data-design-2.md §2).

export type Category = 'operational' | 'internal';

/** `body` false: it carries a link that signs in or joins, or quotes a team's repository. */
export const KINDS = {
	sign_in: { category: 'operational', body: false },
	invitation: { category: 'operational', body: false },
	email_confirm: { category: 'operational', body: false },
	daily_email: { category: 'operational', body: false },
	daily_slack: { category: 'operational', body: false },
	slack_reply: { category: 'operational', body: false },
	team_digest: { category: 'operational', body: false },
	alert: { category: 'internal', body: true }
} as const satisfies Record<string, { category: Category; body: boolean }>;

export type Kind = keyof typeof KINDS;

export const KEPT_DAYS: Record<Category, number> = { operational: 400, internal: 90 };

export type Outcome = 'sending' | 'sent' | 'refused' | 'failed' | 'not set up';

/** `d…@example.com`, or the first letter of a Slack id. */
export function maskRecipient(recipient: string | null): string | null {
	if (!recipient) return null;
	const at = recipient.lastIndexOf('@');
	return `${recipient[0]}…${at < 0 ? '' : recipient.slice(at)}`;
}
