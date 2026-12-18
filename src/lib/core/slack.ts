// The Slack app's direct message (PM43): the daily email's content (PM44) as Slack blocks, with plain
// text for notifications and for Slack clients that can't show blocks. Titles and reasons come from
// repositories, so Slack's three special characters are escaped and nobody can be mentioned.
import { KIND, type DigestItem, type DigestProject } from './evidence.ts';
import type { Notice } from './email.ts';

/** Items listed for a project before "and N more", as in the email. */
const MOST = 20;
/** Slack refuses a section over 3,000 characters; a project's list is cut before that. */
const SECTION = 2900;

export interface SlackMessage {
	text: string;
	blocks: Record<string, unknown>[];
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/** A link's label can't hold `|` or `>`, which would end it early. */
const label = (s: string) => esc(s).replace(/\|/g, '¦');
const link = (url: string, text: string) =>
	`<${url.replace(/[<>|]/g, encodeURIComponent)}|${label(text)}>`;

const about = (i: DigestItem) => {
	const age = i.days === null ? '' : i.days === 0 ? ', today' : `, ${i.days}d`;
	return `${KIND[i.kind]}${age}`;
};

const section = (text: string) => ({ type: 'section', text: { type: 'mrkdwn', text } });

/** The daily message, or null when nothing waits and nothing needs them: an empty one isn't sent. */
export function slackDigest(
	projects: DigestProject[],
	notices: Notice[],
	settings: string
): SlackMessage | null {
	const some = projects.filter((p) => p.items.length);
	if (!some.length && !notices.length) return null;
	const total = some.reduce((n, p) => n + p.items.length, 0);
	const waiting = total
		? `${total} ${total === 1 ? 'item is' : 'items are'} waiting on a person`
		: null;
	const needs = notices.length
		? `${notices.length} ${notices.length === 1 ? 'thing needs' : 'things need'} you`
		: null;
	const blocks: Record<string, unknown>[] = [];
	if (needs) {
		blocks.push(section(`*${needs}*`));
		for (const n of notices) blocks.push(section(`${link(n.url, n.title)}\n${esc(n.text)}`));
	}
	if (waiting) blocks.push(section(`*${waiting}*`));
	for (const p of some) {
		const lines = [`*${link(p.url, p.name)}*`];
		let shown = 0;
		for (const i of p.items.slice(0, MOST)) {
			const why = i.waiting && i.kind !== 'reply' ? ` — ${esc(i.waiting)}` : '';
			const line = `• ${link(i.url, i.id)} ${esc(i.title)} (${about(i)})${why}`;
			if ([...lines, line].join('\n').length > SECTION - 40) break;
			lines.push(line);
			shown++;
		}
		const more = p.items.length - shown;
		if (more > 0) lines.push(`• ${link(p.url, `and ${more} more`)}`);
		blocks.push(section(lines.join('\n')));
	}
	blocks.push({
		type: 'context',
		elements: [
			{
				type: 'mrkdwn',
				text: `You asked for this daily message. Stop it or change it in ${link(settings, 'your settings')}.`
			}
		]
	});
	// Slack allows 50 blocks: the last ones give way to a link to everything.
	if (blocks.length > 50)
		blocks.splice(48, blocks.length - 49, section(link(settings, 'and more')));
	return { text: [needs, waiting].filter(Boolean).join(', and ') + ' in Project Magic', blocks };
}
