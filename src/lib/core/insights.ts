// What may cross the Insights API (PM96; standards.md §6): counts and metadata, never who or what.
import { redact } from './ops.ts';

/** Groups smaller than this say too much about the few in them. */
export const SUPPRESSED_UNDER = 5;
export const small = (n: number): number | '<5' => (n < SUPPRESSED_UNDER ? '<5' : n);

export const MOST_DAYS = 400;

/** The `days` parameter; null when it isn't one. */
export function daysAsked(raw: string | null): number | null {
	if (raw === null) return 30;
	return /^[1-9]\d*$/.test(raw) ? Math.min(Number(raw), MOST_DAYS) : null;
}

/** The route an address belongs to, from the app's own list, so that no repository, item or token
 * in it is given out. `other` when it is none of them. */
export function routePattern(path: string | null, routes: string[]): string {
	if (!path) return 'other';
	const asked = path.split(/[?#]/)[0];
	if (routes.includes(asked)) return asked;
	const parts = asked.split('/');
	const fits = (route: string) => {
		const want = route.split('/');
		const rest = want.at(-1)?.startsWith('[...');
		if (rest ? parts.length < want.length - 1 : parts.length !== want.length) return false;
		return want.every(
			(w, i) => w.startsWith('[...') || (w.startsWith('[') ? !!parts[i] : w === parts[i])
		);
	};
	return routes.find(fits) ?? 'other';
}

const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Free text with what could say who, or whose, taken out: addresses, links, `@` handles, numbers and
 * every name the service knows, each word of a person's name too. It can't know a name it was never
 * told. */
export function scrub(text: string, names: string[]): string {
	const known = [...new Set(names.flatMap((n) => [n, ...n.split(/\s+/)]))]
		.filter((n) => n.trim().length > 1)
		.sort((a, b) => b.length - a.length);
	let out = redact(text)
		.replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, '[link]')
		.replace(/(?<![\w.])@[\w-]+/g, '[name]');
	for (let i = 0; i < known.length; i += 500)
		out = out.replace(
			new RegExp(
				`(?<![\\p{L}\\p{N}])(?:${known
					.slice(i, i + 500)
					.map(escaped)
					.join('|')})(?![\\p{L}\\p{N}])`,
				'giu'
			),
			'[name]'
		);
	return out.replace(/\d+/g, '#');
}
