// The help pages (PM98): which there are, which part of them each screen links to, and how one is made
// from its Markdown in help/. Pure; server/help.ts reads the files.
import { parseMarkdown, plain } from './markdown.ts';
import { renderMarkdown, type TocEntry } from './render.ts';

export type HelpGroup = 'use' | 'team' | 'run';

/** Every page, in the order the index lists them. The name is its file in help/, and its address. */
export const HELP_PAGES: readonly { slug: string; group: HelpGroup }[] = [
	{ slug: 'connect-a-repository', group: 'use' },
	{ slug: 'follow-progress', group: 'use' },
	{ slug: 'add-and-change-items', group: 'use' },
	{ slug: 'accept-work', group: 'use' },
	{ slug: 'slack', group: 'use' },
	{ slug: 'when-something-goes-wrong', group: 'use' },
	{ slug: 'people', group: 'team' },
	{ slug: 'your-account', group: 'team' },
	{ slug: 'run-your-own', group: 'run' },
	{ slug: 'set-up-github-app', group: 'run' },
	{ slug: 'set-up-slack', group: 'run' },
	{ slug: 'set-up-email', group: 'run' }
];

/** The part of the help each signed-in screen links to. A test fails for a screen with none. */
export const HELP_FOR: Record<string, string> = {
	'/': 'follow-progress#find-what-waits-on-you',
	'/activity': 'follow-progress#find-what-waits-on-you',
	'/search': 'follow-progress#search-or-ask-a-question',
	'/ask': 'follow-progress#search-or-ask-a-question',
	'/welcome': 'connect-a-repository#create-your-team',
	'/settings': 'your-account',
	'/slack/installed': 'slack#connect-your-teams-workspace',
	'/slack/linked': 'slack#link-your-slack-account',
	'/billing/stub/[checkout]': 'your-account#plan-and-billing',
	'/p/[repo]': 'follow-progress#look-at-one-project',
	'/p/[repo]/board': 'add-and-change-items#change-or-reorder-items',
	'/p/[repo]/epics': 'follow-progress#look-at-one-project',
	'/p/[repo]/plan': 'follow-progress#look-at-one-project',
	'/p/[repo]/done': 'follow-progress#look-at-one-project',
	'/p/[repo]/delivery': 'follow-progress#look-at-one-project',
	'/p/[repo]/branches': 'follow-progress#look-at-one-project',
	'/p/[repo]/docs/[...path]': 'follow-progress#look-at-one-project',
	'/p/[repo]/edit-doc/[...path]': 'people#what-each-role-can-do',
	'/p/[repo]/new': 'add-and-change-items#add-an-item-or-a-bug',
	'/p/[repo]/i/[id]': 'accept-work#accept-or-send-back-an-item',
	'/p/[repo]/i/[id]/edit': 'add-and-change-items#change-or-reorder-items',
	'/p/[repo]/accept': 'accept-work#accept-several-at-once',
	'/p/[repo]/edits': 'when-something-goes-wrong#your-edit-hasnt-reached-the-main-branch',
	'/tenant': 'people',
	'/tenant/members': 'people#invite-someone-with-a-github-account',
	'/tenant/access': 'people#choose-where-roles-come-from',
	'/tenant/installations': 'connect-a-repository#install-the-app-and-choose-repositories',
	'/tenant/billing': 'your-account#plan-and-billing',
	'/tenant/settings': 'slack#connect-your-teams-workspace',
	'/tenant/audit': 'your-account#see-who-did-what',
	'/tenant/delete': 'your-account#delete-a-team',
	'/admin': 'run-your-own',
	'/admin/ops': 'run-your-own#see-whether-it-is-healthy',
	'/admin/ops/errors': 'run-your-own#see-whether-it-is-healthy',
	'/admin/ops/errors/[fingerprint]': 'run-your-own#see-whether-it-is-healthy',
	'/admin/ops/jobs': 'run-your-own#see-whether-it-is-healthy',
	'/admin/ops/webhooks': 'set-up-github-app#check-it',
	'/admin/ops/project/[id]': 'run-your-own#see-whether-it-is-healthy',
	'/admin/tenants': 'run-your-own#decide-who-can-create-a-team',
	'/admin/tenants/[id]': 'run-your-own#decide-who-can-create-a-team',
	'/admin/tiers': 'run-your-own',
	'/admin/users': 'run-your-own',
	'/admin/installations': 'run-your-own',
	'/admin/settings': 'run-your-own#decide-who-can-create-a-team',
	'/admin/agents': 'run-your-own#let-an-agent-read-how-it-is-doing',
	'/admin/support': 'run-your-own#see-what-was-sent',
	'/admin/feedback': 'run-your-own',
	'/admin/audit': 'run-your-own#see-what-changed',
	'/admin/audit/changes': 'run-your-own#see-what-changed'
};

/** Where Help goes from a screen, or from an error met there; the index where nothing fits. */
export function helpFor(route: string | null, status?: number): string {
	if (status)
		return `/help/when-something-goes-wrong#${
			status >= 500 ? 'you-see-an-error-with-a-reference' : 'a-page-says-not-found-or-not-allowed'
		}`;
	const to = route && Object.hasOwn(HELP_FOR, route) ? HELP_FOR[route] : null;
	return to ? `/help/${to}` : '/help';
}

/** A page's title, and its first paragraph if it has one before its first section. */
export function helpSummary(markdown: string): { title: string; summary: string | null } {
	const [h1, next] = parseMarkdown(markdown).children;
	return {
		title: h1 ? plain(h1) : '',
		summary: next?.type === 'paragraph' ? plain(next).replace(/\s+/g, ' ') : null
	};
}

/** The Slack app's manifest for the copy at `origin`: the hosted service's own as it is written, and
 * another's with its address in place of ours, and without the comments about changing it. */
export function manifestFor(manifest: string, origin: string): string {
	const text = manifest.replace(/^#.*\n/gm, '').trim();
	if (/^https:\/\/(www\.)?projectmagic\.work$/.test(origin)) return text;
	const seen = new Set<string>();
	return text
		.replace(/https:\/\/(www\.)?projectmagic\.work/g, () => origin)
		.split('\n')
		.filter((line) => {
			// Ours has two addresses, which are now the same one twice.
			if (!line.includes(origin)) return true;
			if (seen.has(line)) return false;
			seen.add(line);
			return true;
		})
		.join('\n');
}

/** A page as HTML, with the values that depend on where this copy runs filled in. */
export function renderHelp(
	slug: string,
	markdown: string,
	values: { origin: string; manifest: string }
): { title: string; html: string; toc: TocEntry[] } {
	const text = markdown
		.replaceAll('{{origin}}', () => values.origin)
		.replaceAll('{{slack-manifest}}', () => manifestFor(values.manifest, values.origin));
	const toc: TocEntry[] = [];
	const html = renderMarkdown(text, {
		toc,
		docPath: `${slug}.md`,
		docHref: (path) => `/help/${path.replace(/\.md$/, '')}`
	});
	return { title: helpSummary(markdown).title, html, toc: toc.filter((t) => t.depth === 2) };
}
