// Tenant names, slugs and the sign-up modes (specs/tenants.md §3.2, §8.1). Pure.
import { problem, type Problem } from './problem.ts';

export const SIGNUP_MODES = ['open', 'approval', 'closed'] as const;
export type SignupMode = (typeof SIGNUP_MODES)[number];

/** `closed` unless a platform admin chose otherwise, so a self-hosted copy behaves as today. */
export const parseSignup = (v: unknown): SignupMode =>
	(SIGNUP_MODES as readonly unknown[]).includes(v) ? (v as SignupMode) : 'closed';

/** A slug suggested from a name: lower case, `a-z0-9-`, at most 40 characters. Apostrophes are
 * dropped first, so "Ana's Bakery" is `anas-bakery`, not `ana-s-bakery` (PM81). */
export function slugify(name: string): string {
	return name
		.normalize('NFKD')
		.replace(/[̀-ͯ]/g, '')
		.replace(/['’]/g, '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '')
		.slice(0, 40)
		.replace(/-+$/, '');
}

/** The address a name starts from (PM81): its own slug, or `team` when that is too short or a
 * reserved word. */
export function slugBase(name: string): string {
	const base = slugify(name);
	return base.length >= 3 && !RESERVED.has(base) ? base : 'team';
}

/** A slug that works for any valid name (PM81): the name's own slug, or `team` when that is too
 * short or a reserved word, then `-2`, `-3`, …, always within 40 characters, skipping any `taken`. */
export function chooseSlug(name: string, taken: (slug: string) => boolean): string {
	const first = slugBase(name);
	if (!taken(first)) return first;
	for (let n = 2; n < 1000; n++) {
		const suffix = `-${n}`;
		const candidate = `${first.slice(0, 40 - suffix.length).replace(/-+$/, '')}${suffix}`;
		if (!taken(candidate)) return candidate;
	}
	return first;
}

const SLUG = /^[a-z0-9-]{3,40}$/;
/** Slugs that would collide with the app's own addresses or read as the service itself. */
const RESERVED = new Set([
	'admin',
	'api',
	'app',
	'auth',
	'default-tenant',
	'platform',
	'support',
	'www'
]);

/** Why a slug can't be used, or null. */
export function slugProblem(slug: string): Problem | null {
	if (!SLUG.test(slug)) return problem('team.address_form');
	if (slug.startsWith('-') || slug.endsWith('-')) return problem('team.address_hyphen');
	if (RESERVED.has(slug)) return problem('team.address_reserved');
	return null;
}

/** Why a tenant name can't be used, or null. */
export function nameProblem(name: string): Problem | null {
	const n = name.trim();
	if (n.length < 2) return problem('team.name_missing');
	if (n.length > 80) return problem('team.name_too_long', { most: 80 });
	return null;
}

/** What a tenant's status means to the people in it (shown as a "team" — PM73). */
export const STATUS_NOTICE: Record<string, string> = {
	pending:
		'This team is waiting for approval. You will be able to connect GitHub once it is approved.',
	suspended:
		'This team has been suspended. Nothing is deleted. Contact the people who run this service.',
	deleted: 'This team has been deleted.'
};

/** Days a deleted tenant's data is kept before the cron purges it (§8.4). */
export const PURGE_AFTER_DAYS = 30;
/** Days an installation can stay unclaimed before platform admins are shown it as stale (§3.2). */
export const UNCLAIMED_STALE_DAYS = 7;
