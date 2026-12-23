// Each feature's success signal (PM97; standards.md §6): what is counted, and with what outcomes. A
// count holds no person, team or project. spec.md names each one in the feature it shows working.

export const EVENTS = {
	'sign_in.completed': ['github', 'email'],
	'team.created': ['self'],
	'team.joined': ['invitation', 'email', 'github'],
	'installation.connected': ['github'],
	'item.changed': ['add', 'edit', 'comment', 'other'],
	'item.accepted': ['person', 'rule'],
	'slack.used': ['accept', 'send_back', 'raise'],
	'message.sent': [
		'sign_in',
		'invitation',
		'email_confirm',
		'daily_email',
		'daily_slack',
		'slack_reply',
		'team_digest',
		'alert'
	],
	'question.asked': ['answered'],
	'feedback.sent': ['sent'],
	'mcp.called': ['list_projects', 'get_item', 'epic_items', 'waiting_on_person'],
	'branch.viewed': ['list', 'board'],
	'backlog_md.synced': ['complete', 'partial']
} as const;

export type Event = keyof typeof EVENTS;
export type OutcomeOf<E extends Event> = (typeof EVENTS)[E][number];
