// The demo project (PM74): a made-up company's backlog and plan, shown to anyone at /demo.
//
// It is fixed data, not a repository synced like any other, so that opening the demo can never open
// a team's project: nothing here or under src/routes/demo reads the database or the signed-in
// person's projects (demo.test.ts checks the imports). What is real is everything after the sync:
// the same parsers, status rules and pages as a project's, so the demo can't show something the
// product doesn't do.
import { parseBlob } from '#lib/core/blob.ts';
import { defaults } from '#lib/core/config.ts';
import { drift, type Drift, type MergedPr } from '#lib/core/drift.ts';
import { evidenceFor, type Evidence, type PrEvidence } from '#lib/core/evidence.ts';
import {
	assembleState,
	type PrInfo,
	type ProjectState,
	type RefInput,
	type StoredBacklog,
	type StoredPlan
} from '#lib/core/state.ts';
import BACKLOG from './backlog.md?raw';
import PROGRESS from './progress.md?raw';

/** Where the project's pages are. A literal folder: there is no `[repo]` for a name to slip into. */
export const DEMO_BASE = '/demo/acme';
/** What stands in for GitHub: a page saying what the link would open. */
export const DEMO_GITHUB = '/demo/github';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

const backlogOf = (text: string) => parseBlob('backlog', text, 'website', 'main') as StoredBacklog;
const planOf = (text: string) => parseBlob('progress', text, 'website', 'main') as StoredPlan;

/** The files on the branch that is building AW12: its own copy of the item and of the plan. */
const INVOICES_BACKLOG = BACKLOG.replace(
	'**Status:** todo · **Size:** M · **Type:** feature · **For:** agent.claude · **Plan:** 3.4, 3.5',
	'**Status:** in progress · **Size:** M · **Type:** feature · **For:** agent.claude · **Branch:** `feat/aw12-invoices` · **Plan:** 3.4, 3.5'
).replace(
	'AW10 decides what the VAT line says.',
	'AW10 decides what the VAT line says.\n\n**Decided:** one sequence for the whole shop, with no gaps, because the tax office asks about gaps.'
);
const INVOICES_PROGRESS = PROGRESS.replace(
	'| 3.4 | Number invoices in sequence | todo |',
	'| 3.4 | Number invoices in sequence | done |'
).replace(
	'| 3.5 | Draw the invoice as a PDF | todo |',
	'| 3.5 | Draw the invoice as a PDF | in progress |'
);

export const DEMO_FILES: Record<string, string> = {
	'backlog.md': BACKLOG,
	'PROGRESS.md': PROGRESS
};

const parsed = {
	main: { backlog: backlogOf(BACKLOG), plan: planOf(PROGRESS) },
	invoices: { backlog: backlogOf(INVOICES_BACKLOG), plan: planOf(INVOICES_PROGRESS) }
};

/** Merged pull requests, as the delivery sync keeps them: the evidence on built items. */
const MERGED: {
	number: number;
	ago: number;
	head: string;
	backlog: string[];
	evidence: PrEvidence;
}[] = [
	{
		number: 40,
		ago: 5 * HOUR,
		head: 'fix/aw17-basket-sign-in',
		backlog: ['AW17'],
		evidence: {
			additions: 64,
			deletions: 21,
			files: 4,
			ci: 'success',
			preview: `${DEMO_GITHUB}/preview/40`
		}
	},
	{
		number: 38,
		ago: 2 * DAY,
		head: 'feat/aw7-renewal-reminders',
		backlog: ['AW7'],
		evidence: {
			additions: 212,
			deletions: 18,
			files: 9,
			ci: 'success',
			preview: `${DEMO_GITHUB}/preview/38`
		}
	}
];

/** Shipped items: removed from the backlog, so only history has them. */
const SHIPPED = [
	{
		itemId: 'AW11',
		title: 'Refund part of an order',
		ago: 3 * DAY,
		prNumber: 36,
		removedOid: '4be1c07d52a9f6308e17',
		text: 'Support could only refund a whole order. They can now choose the lines, and the receipt shows what was returned.'
	},
	{
		itemId: 'AW8',
		title: 'Retry a card payment that fails',
		ago: 8 * DAY,
		prNumber: 33,
		removedOid: 'c93a2f6e1180bd4475f2',
		text: 'Try again after one, three and seven days, and tell the customer each time.'
	},
	{
		itemId: 'AW6',
		title: 'Change how often a refill comes',
		ago: 16 * DAY,
		prNumber: 29,
		removedOid: '07d5e8b1c64f92a3be60',
		text: 'From the account page, starting with the delivery after next.'
	}
];

function pr(number: number, head: string, title: string, body: string, createdAt: string): PrInfo {
	return {
		number,
		title,
		body,
		state: 'OPEN',
		isDraft: false,
		url: `${DEMO_GITHUB}/pull/${number}`,
		baseRefName: 'main',
		headRefName: head,
		createdAt,
		mergedAt: null
	};
}

export interface Demo {
	state: ProjectState;
	drift: Record<string, Drift[]>;
	evidence: Record<string, Evidence>;
}

/** The demo as it would look now: its times are ages, so it never goes stale. */
export function demo(now = Date.now()): Demo {
	const at = (ago: number) => new Date(now - ago).toISOString();
	const branch = (
		name: string,
		ago: number,
		[ahead, behind]: [number, number],
		message: string,
		prs: PrInfo[] = [],
		files = parsed.main
	): RefInput => ({
		name,
		headOid: name,
		committedAt: at(ago),
		ahead,
		behind,
		active: true,
		message,
		prs,
		...files
	});
	const refs = [
		branch('main', 5 * HOUR, [0, 0], 'AW17: keep the basket when someone signs in (#40)'),
		branch(
			'feat/aw12-invoices',
			25 * MIN,
			[3, 0],
			'Number invoices in sequence',
			[],
			parsed.invoices
		),
		branch('feat/aw9-bank-transfer', 3 * HOUR, [5, 1], 'Hold the order until the money arrives', [
			pr(
				41,
				'feat/aw9-bank-transfer',
				'AW9: pay by bank transfer',
				'Backlog: AW9\nPlan: 3.6',
				at(3 * HOUR)
			)
		]),
		branch('feat/aw15-forgiving-search', 4 * DAY, [2, 6], 'Match words one letter apart'),
		branch('spike/hosting', 30 * HOUR, [1, 2], 'Time the product page on two hosts')
	];
	const state: ProjectState = {
		...assembleState({
			owner: 'acme',
			repo: 'website',
			config: { ...defaults({ name: 'Acme website', defaultBranch: 'main' }), inference: false },
			configWarnings: [],
			refs,
			done: SHIPPED.map((d) => ({
				itemId: d.itemId,
				title: d.title,
				lastBody: `### ${d.itemId} ${d.title}\n**Status:** done\n\n${d.text}\n`,
				removedOid: d.removedOid,
				removedAt: at(d.ago),
				prNumber: d.prNumber
			})),
			lastSyncAt: at(2 * MIN),
			lastError: null,
			now
		}),
		base: DEMO_BASE,
		repoUrl: DEMO_GITHUB
	};
	const merged: (MergedPr & { url: string; evidence: PrEvidence })[] = MERGED.map((m) => ({
		number: m.number,
		at: at(m.ago),
		head: m.head,
		backlog: m.backlog,
		evidence: m.evidence,
		url: `${DEMO_GITHUB}/pull/${m.number}`
	}));
	return {
		state,
		drift: drift(
			state.items.map((i) => ({
				id: i.id,
				status: i.status,
				branches: i.branches,
				openPr: i.prs.some((p) => p.state === 'OPEN')
			})),
			merged,
			[],
			state.stallHours,
			now
		),
		evidence: Object.fromEntries(
			state.items
				.filter((i) => i.status === 'built')
				.map((i) => [i.id, evidenceFor({ id: i.id, body: i.body }, merged)])
		)
	};
}

/** What a link to GitHub would have opened, or null when the demo has no such thing. */
export function demoLink(path: string): {
	what: string;
	title: string;
	file: string | null;
} | null {
	const [kind, ...rest] = path.split('/');
	const name = rest.join('/');
	const { state } = demo();
	const pulls = new Map([
		...state.branches.flatMap((b) => b.prs.map((p) => [p.number, p.title] as const)),
		...MERGED.map(
			(m) =>
				[
					m.number,
					state.items.find((i) => i.id === m.backlog[0])?.titleText ?? m.backlog[0]
				] as const
		),
		...SHIPPED.map((d) => [d.prNumber, d.title] as const)
	]);
	const pull = pulls.get(Number(name));
	if (path === '') return { what: 'the repository', title: 'acme/website', file: null };
	if (kind === 'tree' && state.branches.some((b) => b.name === name))
		return { what: 'the branch', title: name, file: null };
	if (kind === 'pull' && pull)
		return { what: 'the pull request', title: `#${name} ${pull}`, file: null };
	if (kind === 'preview' && MERGED.some((m) => String(m.number) === name))
		return { what: 'the preview deployment of', title: `#${name} ${pull}`, file: null };
	if (kind === 'commit' && SHIPPED.some((d) => d.removedOid === name))
		return { what: 'the commit', title: name.slice(0, 7), file: null };
	if (kind === 'blob' && rest[0] === 'main' && Object.hasOwn(DEMO_FILES, rest.slice(1).join('/')))
		return { what: 'the file', title: rest.slice(1).join('/'), file: DEMO_FILES[rest[1]] };
	return null;
}
