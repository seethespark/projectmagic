// Errors that cross a boundary are a registered code with parameters, never prose (standards.md §3,
// features.md "Errors and language"; PM92). The words for each are in messages/<locale>.json as
// `error_` and the code with its dots as underscores, rendered at the edge in the reader's locale
// (`#lib/text.ts`). A code is never renamed or reused: retire it, and add another.

/** Every registered code. Add to the end of a group; never remove one that has shipped. */
export const CODES = [
	// Teams and their members
	'team.last_admin',
	'team.only_admin_of',
	'team.only_platform_admin',
	'team.last_admin_anywhere',
	'team.not_member',
	'team.admin_needs_github',
	'team.already_member',
	'team.already_member_address',
	'team.full',
	'team.no_email_members',
	'team.email_member_role',
	'plan.member_limit',
	// Invitations
	'invitation.gone',
	'invitation.not_open',
	'invitation.other_github_account',
	'invitation.other_address',
	'invitation.daily_limit',
	'invitation.address_refused',
	'invitation.not_sent',
	// Forms
	'form.choose_role',
	'form.type_to_confirm',
	// People
	'account.disabled',
	'account.name_length',
	'invitation.just_accepted',
	// GitHub and email
	'github.no_such_user',
	'email.off',
	'email.address_missing',
	'email.address_invalid',
	// Pages, items and files
	'page.not_found',
	'access.project_role',
	'access.team_role',
	'access.team_not_active',
	'access.platform_only',
	'server.unexpected',
	'item.not_found',
	'branch.not_found',
	'doc.not_found',
	'file.not_on_branch',
	'file.too_large',
	'file.not_image',
	'project.no_backlog',
	'project.no_plan',
	'signin.link_expired',
	'item.title_missing',
	'item.title_one_line',
	'item.area_form',
	'item.type_form',
	'item.plan_form',
	'assignee.kind',
	'assignee.form',
	'epic.name_too_long',
	'epic.bad_form',
	'epic.new_needs_github',
	'epic.no_epics_file',
	'epic.file_changed',
	// Feedback and raising from Slack
	'feedback.sign_in',
	'feedback.score_range',
	'feedback.too_long',
	'feedback.empty',
	'feedback.too_many',
	'raise.title',
	'raise.detail',
	'raise.type',
	'slack.say_why',
	'slack.not_linked',
	'slack.webhook_form',
	// Editing
	'edit.triage_only_new',
	'edit.no_section',
	'edit.id_in_use',
	'edit.item_gone',
	'edit.item_changed',
	'edit.no_longer_editor',
	'edit.file_needs_github',
	'edit.path_needs_github',
	'edit.backlog_changed',
	'accept.change_kind',
	'accept.drop_wait',
	'accept.set_status',
	'accept.built_wait',
	'accept.ask_admin',
	'accept.none_ticked',
	'accept.items_changed',
	'accept.partly',
	'plan.bad_status',
	'plan.no_task',
	'plan.task_changed',
	'doc.too_large',
	'approve.merge_refused',
	'comment.empty',
	'comment.too_long',
	'form.tick_to_confirm',
	'pending.saving_now',
	'github.signin_expired',
	'slack.signin_expired',
	// Teams, settings, Slack, email and billing
	'slack.request_refused',
	'installation.choose',
	'installation.not_here',
	'installation.not_visible',
	'installation.unknown',
	'installation.removed',
	'installation.other_team',
	'installation.not_admin',
	'access.choose_mode',
	'access.not_in_team',
	'access.email_member_role',
	'access.accept_needs_editor',
	'billing.choose_interval',
	'billing.nothing_to_cancel',
	'billing.not_set_up',
	'billing.not_on_sale',
	'ask.support_session',
	'ask.hidden',
	'team.signup_closed',
	'team.create_needs_github',
	'team.not_found',
	'team.address_taken',
	'signin.not_invited',
	'email.not_set_up',
	'email.confirm_limit',
	'email.refused',
	'email.confirm_not_sent',
	'support.say_why',
	'feature.needs_migration',
	'approve.needs_repo_admin',
	'slack.connect_cancelled',
	'slack.link_expired',
	'slack.needs_admin',
	'slack.no_workspace',
	'slack.link_cancelled',
	'slack.no_user',
	'slack.no_team_here',
	'slack.no_team',
	'slack.not_set_up'
] as const;

export type Code = (typeof CODES)[number];
export type Params = Record<string, string | number>;
/** What went wrong, for the reader: a registered code and what its message needs. */
export type Problem = { code: Code; params?: Params };

/** A code's form: lower-case words joined by underscores, in dotted groups, as `plinth`'s `code`. */
export const CODE_FORM = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/;

export const problem = (code: Code, params?: Params): Problem =>
	params ? { code, params } : { code };

/** The catalogue's id for a code's message. */
export const messageId = (code: string) => `error_${code.replaceAll('.', '_')}`;

const known = new Set<string>(CODES);
export const isCode = (v: unknown): v is Code => typeof v === 'string' && known.has(v);
