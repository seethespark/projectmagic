// The page's address as the address bar shows it. Filters are set with a shallow `goto`, which
// changes the bar but leaves `page.url` as it was when the page opened, so anything built from
// `page.url` alone loses them (BUG4).
interface Addressed {
	url: { href: string };
	shallow?: { url: { href: string } } | null;
}

/** A copy of the address in the bar, filters included. */
export function shownUrl(page: Addressed): URL {
	return new URL((page.shallow?.url ?? page.url).href);
}

/** Flags an action adds to say how it went. They are about that one time, so never carried on. */
const ONCE = ['merge', 'lag', 'pending'];

/** The path and query to come back to, without the last action's flags. */
export function pathOf(url: URL): string {
	const u = new URL(url.href);
	for (const k of ONCE) u.searchParams.delete(k);
	return u.pathname + u.search;
}
