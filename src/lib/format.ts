// Small formatting helpers shared by server and browser. Dates, times and numbers go through Intl in
// the reader's locale (PM92).
import { locale, m } from '#lib/text.ts';

/** How long ago, in the reader's locale: "now", "12 min ago", "3 hr ago", "yesterday", then a date (PM92). */
export function ago(iso: string | null | undefined, now = Date.now(), lang = locale()): string {
	if (!iso) return m.time_never();
	const at = Date.parse(iso);
	// Not a date: shown as it came, as before, rather than thrown.
	if (Number.isNaN(at)) return iso;
	const s = Math.max(0, (now - at) / 1000);
	const rel = new Intl.RelativeTimeFormat(lang, { numeric: 'auto', style: 'short' });
	if (s < 60) return rel.format(0, 'second');
	if (s < 3600) return rel.format(-Math.floor(s / 60), 'minute');
	if (s < 86_400) return rel.format(-Math.floor(s / 3600), 'hour');
	if (s < 30 * 86_400) return rel.format(-Math.floor(s / 86_400), 'day');
	return new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeZone: 'UTC' }).format(
		new Date(iso)
	);
}

export function plural(n: number, one: string, many = `${one}s`): string {
	return `${n} ${n === 1 ? one : many}`;
}

export const STATUS_ORDER = [
	'in progress',
	'in review',
	'blocked',
	'built',
	'todo',
	'done'
] as const;

/** A span in hours as "40 min", "14 h" or "3.5 days". */
export function duration(hours: number | null | undefined): string {
	if (hours === null || hours === undefined || Number.isNaN(hours)) return '—';
	if (hours < 1) return `${Math.max(1, Math.round(hours * 60))} min`;
	if (hours < 48) return `${Math.round(hours)} h`;
	return `${Math.round((hours / 24) * 10) / 10} days`;
}
