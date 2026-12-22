// The session: an HTTP-only, signed cookie carrying the account id as `acc_…` (spec §11.1). The user is
// re-read on every request, so disabling them takes effect at once.
import type { Cookies } from '@sveltejs/kit';
import { formatId, parseId } from '#lib/core/ids.ts';
import { sign, unsign } from './crypto.ts';

export const SESSION_COOKIE = 'pm_session';
export const SESSION_DAYS = 30;

export function readSession(
	cookie: string | undefined,
	secret: string,
	now = Date.now()
): string | null {
	// With no secret, a signature would be checked with nothing: nobody is signed in.
	if (!cookie || !secret) return null;
	const value = unsign(cookie, secret);
	if (!value) return null;
	const [formatted, issued] = value.split(':');
	const userId = parseId('account', formatted);
	if (!userId || !issued) return null;
	if (now - Number(issued) * 1000 > SESSION_DAYS * 86_400_000) return null;
	return userId;
}

export function sessionValue(userId: string, secret: string, now = Date.now()): string {
	return sign(`${formatId('account', userId)}:${Math.floor(now / 1000)}`, secret);
}

export function setSession(cookies: Cookies, userId: string, secret: string): void {
	cookies.set(SESSION_COOKIE, sessionValue(userId, secret), {
		path: '/',
		httpOnly: true,
		sameSite: 'lax',
		secure: true,
		maxAge: SESSION_DAYS * 86_400
	});
}

export function clearSession(cookies: Cookies): void {
	cookies.delete(SESSION_COOKIE, { path: '/' });
}
