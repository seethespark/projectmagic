// The help pages' text (PM98), built into the app from help/*.md and the Slack manifest.
import manifest from '../../../docs/slack-app.yaml?raw';
import { HELP_PAGES, helpSummary, renderHelp } from '#lib/core/help.ts';

const FILES = import.meta.glob<string>('/help/*.md', {
	query: '?raw',
	import: 'default',
	eager: true
});
const text = (slug: string) => FILES[`/help/${slug}.md`];

export const helpIndex = () => HELP_PAGES.map((p) => ({ ...p, ...helpSummary(text(p.slug)) }));

/** A page, or null when there is none by that name. */
export function helpPage(slug: string, origin: string) {
	return HELP_PAGES.some((p) => p.slug === slug)
		? renderHelp(slug, text(slug), { origin, manifest })
		: null;
}
