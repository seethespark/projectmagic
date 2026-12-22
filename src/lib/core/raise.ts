// An item raised from Slack (PM69), by someone who may have no GitHub account. What they typed is
// untrusted: agents read these files. So the title is one plain line, the detail is kept as a quoted
// report under who raised it and where, and the item is `For: person` until someone places it.
import { quoteAgentMentions } from './assignee.ts';
import { DEFAULT_TYPE, TYPES, updateMeta, type TypeValue } from './meta.ts';
import type { NewItem } from './splice.ts';
import { problem, type Problem } from './problem.ts';

export const TITLE_MOST = 120;
export const DETAIL_MOST = 3000;

/** One line, with no control characters or markdown that would change what the heading is. */
export function cleanTitle(raw: string): string {
	return raw
		.replace(/\p{Cc}+/gu, ' ')
		.replace(/[`*_#<>[\]|\\]/g, '')
		.replace(/\s+/g, ' ')
		.trim()
		.slice(0, TITLE_MOST);
}

export function raiseProblem(title: string, detail: string, type: string): Problem | null {
	if (!cleanTitle(title)) return problem('raise.title');
	if (detail.length > DETAIL_MOST) return problem('raise.detail', { most: DETAIL_MOST });
	if (!(TYPES as readonly string[]).includes(type)) return problem('raise.type');
	return null;
}

/** The detail as a quoted report: every line behind `>`, so nothing in it is a heading or a meta line. */
export function quoted(detail: string): string {
	const text = quoteAgentMentions(detail.replace(/\r\n?/g, '\n').trim());
	return text
		.split('\n')
		.map((l) => (l.trim() ? `> ${l.replace(/[^\P{Cc}\t]/gu, '')}` : '>'))
		.join('\n');
}

export function raisedItem(r: {
	id: string;
	title: string;
	type: TypeValue;
	detail: string;
	/** Who raised it, as written: `@login`, or a name with no GitHub account. */
	by: string;
	/** The Slack message it came from, when it came from one. */
	link: string | null;
	date: string;
	inBugsFile: boolean;
}): NewItem {
	const where = r.link ? `in Slack, from [this message](${r.link})` : 'in Slack';
	const report = r.detail.trim() ? `\n\n${quoted(r.detail)}` : '';
	return {
		id: r.id,
		title: cleanTitle(r.title),
		star: false,
		job: null,
		meta: [
			...updateMeta([], {
				status: 'todo',
				...(r.type === (r.inBugsFile ? 'bug' : DEFAULT_TYPE) ? {} : { type: r.type })
			}),
			{ key: 'Raised', value: r.date },
			...updateMeta([], { for: 'person' })
		],
		body: `Raised by ${r.by} ${where}, for triage.${report}`
	};
}
