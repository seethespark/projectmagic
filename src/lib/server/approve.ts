// The App approves an edits pull request, and the person's own merge then goes ahead (PM71, spec
// §10.2a). No SvelteKit imports: the clients and the records are passed in.
import { mayApprove, reviewFreePaths, wantsReview, type PullFacts } from '#lib/core/approve.ts';
import { parseConfig } from '#lib/core/config.ts';
import type { GitHubClient } from './github-client.ts';
import { sayCode } from '#lib/text.ts';

/** Also how our approval is recognised when it has to be withdrawn. */
export const APPROVAL_BODY =
	'Approved by Project Magic: every commit is an edit made in Project Magic, and only its backlog, bugs, epics and plan files change.';

export interface Approver {
	app: GitHubClient;
	/** Whether everyone whose edit is on this pull request, or in these commits, may edit the project
	 * now: the same decision as any edit's. */
	allowed(pr: number, shas: string[]): Promise<boolean>;
	/** Of these commits, the ones Project Magic made for a person. */
	ours(shas: string[]): Promise<string[]>;
	/** Notes that an approval may stand on this pull request, or that none does. */
	mark(pr: number, standing: boolean): Promise<void>;
	sleep?(ms: number): Promise<void>;
}

export type MergeReply = { status: number; body: { sha?: string; message?: string } | null };
export type Approved = { merged: string } | { why: string };

const ok = (status: number) => status >= 200 && status < 300;
const messageOf = (r: { status: number; body: unknown }) =>
	(r.body as { message?: string } | null)?.message ?? `status ${r.status}`;

/** A whole REST list, or null if any page can't be read. */
async function list<T>(gh: GitHubClient, path: string): Promise<T[] | null> {
	const out: T[] = [];
	for (let page = 1; page <= 30; page++) {
		const r = await gh.send<T[]>('GET', `${path}?per_page=100&page=${page}`);
		if (!ok(r.status)) return null;
		out.push(...r.body);
		if (r.body.length < 100) break;
	}
	return out;
}

/**
 * Withdraws the App's approval, if it stands. An approval outlives the commit it names, so one left
 * behind would count towards whatever is pushed next. True when none is left.
 */
export async function withdraw(app: GitHubClient, repo: string, pr: number): Promise<boolean> {
	type Review = { id: number; state: string; body: string | null; user: { type: string } | null };
	const reviews = await list<Review>(app, `${repo}/pulls/${pr}/reviews`);
	if (!reviews) return false;
	let gone = true;
	for (const r of reviews)
		if (r.state === 'APPROVED' && r.user?.type === 'Bot' && r.body === APPROVAL_BODY) {
			const res = await app.send('PUT', `${repo}/pulls/${pr}/reviews/${r.id}/dismissals`, {
				message: sayCode('approve.merge_refused'),
				event: 'DISMISS'
			});
			gone &&= ok(res.status);
		}
	return gone;
}

const sleeper = (a: Approver) =>
	a.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));

/**
 * The commit the pull request is at, if Project Magic can vouch for all of it, or why it can't.
 * Asked before the App approves it, and before the App merges it for someone with no GitHub account
 * (PM70). `expected` is the commit just made.
 */
export async function vouch(
	a: Approver,
	repo: string,
	number: number,
	expected: string | null = null
): Promise<{ sha: string } | { why: string }> {
	const sleep = sleeper(a);
	// GitHub can answer with the branch as it was a moment ago, so wait for the commit just made.
	let pr: PullFacts;
	for (let attempt = 0; ; attempt++) {
		const r = await a.app.send<PullFacts>('GET', `${repo}/pulls/${number}`);
		if (!ok(r.status)) return { why: `GitHub wouldn’t show the pull request: ${messageOf(r)}` };
		pr = r.body;
		if (!expected || pr.head.sha === expected) break;
		if (attempt === 2) return { why: 'the branch has moved' };
		await sleep(1000);
	}
	const base = pr.base.repo.default_branch;
	const [files, commits, config] = await Promise.all([
		list<{ filename: string; status: string }>(a.app, `${repo}/pulls/${number}/files`),
		list<{ sha: string }>(a.app, `${repo}/pulls/${number}/commits`),
		a.app.send<{ content: string }>(
			'GET',
			`${repo}/contents/.projectmagic.yml?ref=${encodeURIComponent(base)}`
		)
	]);
	if (!files || !commits) return { why: 'GitHub wouldn’t list what it changes' };
	if (!ok(config.status) && config.status !== 404)
		return { why: `GitHub wouldn’t show .projectmagic.yml: ${messageOf(config)}` };
	const text =
		config.status === 404 ? null : Buffer.from(config.body.content, 'base64').toString('utf8');
	const shas = commits.map((c) => c.sha);
	const decision = mayApprove(pr, files, commits, {
		paths: reviewFreePaths(parseConfig(text, { name: repo, defaultBranch: base }).config),
		ours: await a.ours(shas)
	});
	if (!decision.ok) return { why: decision.why };
	if (!(await a.allowed(number, shas)))
		return { why: 'someone whose edit it holds can no longer edit here' };
	return { sha: pr.head.sha };
}

/**
 * Checks the pull request, approves the commit it checked, and merges that commit with `merge`. If
 * it doesn't merge, the approval is withdrawn. `expected` is the commit just made.
 */
export async function approveAndMerge(
	a: Approver,
	repo: string,
	number: number,
	merge: (sha: string) => Promise<MergeReply>,
	expected: string | null = null
): Promise<Approved> {
	const sleep = sleeper(a);
	const checked = await vouch(a, repo, number, expected);
	if ('why' in checked) return checked;

	// Noted first: if this request dies between the two, the next sync withdraws the approval.
	await a.mark(number, true);
	let merged: string | null = null;
	let why = '';
	try {
		const review = await a.app.send('POST', `${repo}/pulls/${number}/reviews`, {
			event: 'APPROVE',
			commit_id: checked.sha,
			body: APPROVAL_BODY
		});
		if (!ok(review.status)) why = `GitHub refused the approval: ${messageOf(review)}`;
		else
			// The approval can take a moment to count. Any other refusal ends it at once, above all that
			// the branch was modified: until it is withdrawn, it counts for what was just pushed.
			for (let attempt = 0; attempt < 3 && merged === null; attempt++) {
				if (attempt) await sleep(1500);
				const r = await merge(checked.sha);
				if (ok(r.status) && r.body?.sha) merged = r.body.sha;
				else {
					why = `GitHub still refused the merge: ${messageOf(r)}`;
					if (r.status === 409 || !wantsReview(messageOf(r))) break;
				}
			}
	} finally {
		// Left marked if it can't be withdrawn now, so that the next sync tries again.
		if (merged !== null || (await withdraw(a.app, repo, number).catch(() => false)))
			await a.mark(number, false);
	}
	return merged === null ? { why } : { merged };
}
