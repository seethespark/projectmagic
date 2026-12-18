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
	'email.address_invalid'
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
