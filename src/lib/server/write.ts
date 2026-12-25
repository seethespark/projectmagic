// The write path (spec §10.2–§10.3). Every edit is a commit on the managed repository's
// `projectmagic` branch, made with the acting user's token, and reaches main through a PR from it,
// which is merged at once (squash) and the branch deleted. If the merge is refused, the PR stays
// open and the edits show as pending. No SvelteKit imports: the client is passed in.
import { EDIT_BRANCH } from '#lib/core/branchref.ts';
import { parseBacklog } from '#lib/core/backlog.ts';
import { describe, itemSource, splice, SpliceError, type Op } from '#lib/core/splice.ts';
import { wantsReview } from '#lib/core/approve.ts';
import { approveAndMerge, vouch, type Approver, type MergeReply } from './approve.ts';
import type { GitHubClient } from './github-client.ts';
import { plainMessage } from '#lib/core/by-email.ts';
import { m, sayCode } from '#lib/text.ts';

export const EDITS_PR_TITLE = 'Project Magic edits';

export interface WriteTarget {
	owner: string;
	repo: string;
	main: string;
	/** The backlog's path on main. */
	path: string;
	autoMerge: boolean;
	/** Whether the project allows batch edits (PM25); only edits.ts reads it. */
	batchEdits?: boolean;
	/** Set when the App may approve an edit that main's protection wants reviewed (PM71). */
	approver?: Approver | null;
	/** Told of every commit made on the edits branch, merges of main included (PM71). */
	wrote?(sha: string): Promise<void>;
	/** Set when the App writes for someone with no GitHub account (PM70): who, read after the change is
	 * made, and the checks it makes before merging, as GitHub's own limits are the App's, not theirs. */
	forSomeone?: { note(): string; checks: Approver };
}

export type WriteResult =
	| { kind: 'merged'; commit: string; pr: number; message: string; baseOid: string }
	| {
			kind: 'pending';
			commit: string;
			pr: number;
			message: string;
			baseOid: string;
			reason: string;
	  }
	| { kind: 'conflict'; theirs: string | null; baseOid: string }
	| { kind: 'unchanged' }
	| {
			kind: 'blocked';
			state: 'edits-not-merged' | 'needs-merge-by-hand';
			detail: string;
			pr?: number;
	  }
	| { kind: 'refused'; detail: string };

export class WriteError extends Error {}
/** A change that stops to ask the person something: nothing is written, and nothing failed. */
export class Question extends Error {}

interface Ref {
	object: { sha: string };
}
interface Pull {
	number: number;
	html_url: string;
	body: string | null;
}
interface Contents {
	sha: string;
	content: string;
	encoding: string;
}

const enc = encodeURIComponent;
const ok = (status: number) => status >= 200 && status < 300;

/** "Your GitHub account can't write to this repository" and friends (§11.2). */
function refused(app: boolean, status: number, body: unknown, doing: string): WriteResult {
	const said = (body as { message?: string } | null)?.message ?? '';
	if (status === 403 || status === 404)
		return {
			kind: 'refused',
			detail: sayCode(app ? 'github.app_may_not' : 'github.you_may_not', { doing, status, said })
		};
	return { kind: 'refused', detail: sayCode('github.refused', { doing, status, said }) };
}

/** A change to one file: what the write path needs to know, whatever the file is (PM6). */
export interface FileChange {
	/** The new text from the current one. Throws SpliceError or WriteError when it can't be made. */
	apply(text: string): string;
	/** The commit message, from the text before the change. */
	describe(text: string): string;
	/** The part of the file the user based the change on, now; compared with `base`. */
	current?(text: string): string | null;
	/** Set when the file may not exist yet: the text to start from, and the file is then made. */
	create?: string;
	/** With `create`: what to say when the file is there already, which is then left alone. */
	onlyNew?: string;
	/** What to say when the file isn't there. */
	gone?: string;
	/** Set to move the file, its bytes unchanged, rather than rewrite it: where to, from the text.
	 * `apply` is then not used. `taken` says why when a file is there already. */
	move?: { to(text: string): string; taken: string };
}

/** An edit to the backlog as a change to its file. */
export function backlogChange(op: Op): FileChange {
	return {
		apply: (text) => splice(text, op),
		describe: (text) => describe(op, parseBacklog(text)),
		current: op.op === 'add' ? undefined : (text) => itemSource(text, op.id)
	};
}

export function applyEdit(
	gh: GitHubClient,
	t: WriteTarget,
	op: Op,
	base: string | null = null
): Promise<WriteResult> {
	return applyChange(gh, t, backlogChange(op), base);
}

/**
 * Applies one change. `base`, for a change to something the user saw, is that part of the file as
 * they saw it; if main's copy has changed since, the result is a conflict for the user to resolve
 * (§10.3 step 4), never an overwrite.
 */
export async function applyChange(
	gh: GitHubClient,
	t: WriteTarget,
	change: FileChange,
	base: string | null = null
): Promise<WriteResult> {
	const repo = `/repos/${enc(t.owner)}/${enc(t.repo)}`;
	const refusal = (status: number, body: unknown, doing: string) =>
		refused(!!t.forSomeone, status, body, doing);

	// 1. The branch's state decides what happens first (§10.2's table).
	const mainRef = await gh.send<Ref>('GET', `${repo}/git/ref/heads/${enc(t.main)}`);
	if (!ok(mainRef.status)) return refusal(mainRef.status, mainRef.body, m.doing_read_main());
	const mainSha = mainRef.body.object.sha;
	const branch = await gh.send<Ref>('GET', `${repo}/git/ref/heads/${EDIT_BRANCH}`);
	const open = await gh.send<Pull[]>(
		'GET',
		`${repo}/pulls?state=open&head=${enc(`${t.owner}:${EDIT_BRANCH}`)}&base=${enc(t.main)}`
	);
	let pr: Pull | null = ok(open.status) && open.body.length ? open.body[0] : null;
	// A branch this call creates is deleted again if the call ends without committing to it, so a
	// conflict or a refusal leaves nothing behind.
	let created = false;
	const cleanup = async (result: WriteResult): Promise<WriteResult> => {
		if (created) await gh.send('DELETE', `${repo}/git/refs/heads/${EDIT_BRANCH}`);
		return result;
	};

	if (branch.status === 404) {
		const made = await gh.send('POST', `${repo}/git/refs`, {
			ref: `refs/heads/${EDIT_BRANCH}`,
			sha: mainSha
		});
		if (!ok(made.status)) return refusal(made.status, made.body, m.doing_create_branch());
		created = true;
		pr = null;
	} else if (!ok(branch.status)) {
		return refusal(branch.status, branch.body, m.doing_read_branch());
	} else if (pr) {
		// An open PR: bring main into the branch first, so the edit is made against today's backlog.
		const cmp = await gh.send<{ behind_by: number }>(
			'GET',
			`${repo}/compare/${enc(t.main)}...${EDIT_BRANCH}`
		);
		if (ok(cmp.status) && cmp.body.behind_by > 0) {
			const merged = await gh.send<{ sha?: string } | null>('POST', `${repo}/merges`, {
				base: EDIT_BRANCH,
				head: t.main,
				commit_message: `Merge ${t.main} into ${EDIT_BRANCH}`
			});
			if (merged.status === 409)
				return {
					kind: 'blocked',
					state: 'needs-merge-by-hand',
					detail: sayCode('edit.conflicts_with_main', { number: pr.number }),
					pr: pr.number
				};
			if (!ok(merged.status))
				return refusal(merged.status, merged.body, m.doing_merge_main({ main: t.main }));
			if (merged.body?.sha) await t.wrote?.(merged.body.sha);
		}
	} else {
		// No open PR. If everything on the branch is already in main, start it again from main;
		// otherwise its commits would be lost, so stop and ask a maintainer.
		const cmp = await gh.send<{ ahead_by: number }>(
			'GET',
			`${repo}/compare/${enc(t.main)}...${EDIT_BRANCH}`
		);
		if (!ok(cmp.status)) return refusal(cmp.status, cmp.body, m.doing_compare());
		// A squash merge never makes the branch's own commits part of main's history, so a branch
		// left behind after one looks unmerged. If its last PR was merged at exactly this commit,
		// nothing on it is lost by starting again.
		const closed = await gh.send<{ merged_at: string | null; head: { sha: string } }[]>(
			'GET',
			`${repo}/pulls?state=closed&head=${enc(`${t.owner}:${EDIT_BRANCH}`)}&base=${enc(t.main)}&sort=updated&direction=desc&per_page=5`
		);
		const squashed =
			ok(closed.status) &&
			closed.body.some((p) => p.merged_at && p.head.sha === branch.body.object.sha);
		if (cmp.body.ahead_by > 0 && !squashed)
			return {
				kind: 'blocked',
				state: 'edits-not-merged',
				detail: sayCode('edit.branch_not_merged', { count: cmp.body.ahead_by, main: t.main })
			};
		const moved = await gh.send('PATCH', `${repo}/git/refs/heads/${EDIT_BRANCH}`, {
			sha: mainSha,
			force: true
		});
		if (!ok(moved.status)) return refusal(moved.status, moved.body, m.doing_reset_branch());
	}

	// 2–4. Read the branch's backlog, splice by id, and commit with the blob sha as
	// compare-and-swap. A change underneath (409) means read again; three tries.
	let commit: string;
	let message: string;
	let baseOid: string;
	for (let attempt = 0; ; attempt++) {
		// A move reads and builds on one commit, so a change made meanwhile is never dropped.
		let at: string = EDIT_BRANCH;
		if (change.move) {
			const head = await gh.send<Ref>('GET', `${repo}/git/ref/heads/${EDIT_BRANCH}`);
			if (!ok(head.status)) return cleanup(refusal(head.status, head.body, m.doing_read_branch()));
			at = head.body.object.sha;
		}
		const file = await gh.send<Contents>(
			'GET',
			`${repo}/contents/${t.path.split('/').map(enc).join('/')}?ref=${at}`
		);
		const missing = file.status === 404 && change.create !== undefined;
		if (file.status === 404 && change.gone)
			return cleanup({ kind: 'refused', detail: change.gone });
		if (!ok(file.status) && !missing)
			return cleanup(refusal(file.status, file.body, m.doing_read_file({ path: t.path })));
		if (!missing && change.onlyNew) return cleanup({ kind: 'refused', detail: change.onlyNew });
		const text = missing
			? change.create!
			: Buffer.from(file.body.content, 'base64').toString('utf8');
		baseOid = missing ? '' : file.body.sha;

		if (base !== null && change.current) {
			const now = change.current(text);
			if (now !== base) return cleanup({ kind: 'conflict', theirs: now, baseOid });
		}
		let next: string;
		try {
			next = change.move ? change.move.to(text) : change.apply(text);
		} catch (e) {
			// Nothing is committed, so a branch made for this goes again (§10.2).
			await cleanup({ kind: 'unchanged' });
			if (e instanceof SpliceError) throw new WriteError(e.message);
			throw e;
		}
		if (!change.move && next === text) return cleanup({ kind: 'unchanged' });
		message = change.describe(text);
		if (t.forSomeone) message = plainMessage(message);

		if (change.move) {
			const there = await gh.send(
				'GET',
				`${repo}/contents/${next.split('/').map(enc).join('/')}?ref=${at}`
			);
			if (there.status !== 404)
				return cleanup(
					ok(there.status)
						? { kind: 'refused', detail: change.move.taken }
						: refusal(there.status, there.body, m.doing_read_file({ path: next }))
				);
			const said = t.forSomeone ? `${message}\n\n${t.forSomeone.note()}` : message;
			const moved = await moveFile(gh, repo, at, t.path, next, baseOid, said);
			if ('sha' in moved) {
				commit = moved.sha;
				await t.wrote?.(commit);
				break;
			}
			// The branch moved on: read it again.
			if (moved.status === 422 && attempt < 2) continue;
			return cleanup(refusal(moved.status, moved.body, m.doing_commit({ path: t.path })));
		}

		const put = await gh.send<{ commit: { sha: string } }>(
			'PUT',
			`${repo}/contents/${t.path.split('/').map(enc).join('/')}`,
			{
				message: t.forSomeone ? `${message}\n\n${t.forSomeone.note()}` : message,
				content: Buffer.from(next, 'utf8').toString('base64'),
				...(missing ? {} : { sha: file.body.sha }),
				branch: EDIT_BRANCH
			}
		);
		if (ok(put.status)) {
			commit = put.body.commit.sha;
			await t.wrote?.(commit);
			break;
		}
		if ((put.status === 409 || put.status === 422) && attempt < 2) continue;
		return cleanup(refusal(put.status, put.body, m.doing_commit({ path: t.path })));
	}

	// 5. The PR that carries the edits to main.
	if (!pr) {
		const made = await gh.send<Pull>('POST', `${repo}/pulls`, {
			title: EDITS_PR_TITLE,
			head: EDIT_BRANCH,
			base: t.main,
			body: 'Edits made in Project Magic.'
		});
		if (!ok(made.status)) return refusal(made.status, made.body, m.doing_open_pr());
		pr = made.body;
	}

	// 6. Merge at once, squashed into one commit on main, and delete the branch (§10.2).
	if (t.autoMerge) {
		const number = pr.number;
		const merge = (sha?: string) =>
			gh.send<MergeReply['body']>('PUT', `${repo}/pulls/${number}/merge`, {
				merge_method: 'squash',
				commit_title: `${message} (#${number})`,
				commit_message: t.forSomeone?.note() ?? '',
				...(sha ? { sha } : {})
			});
		// The App could merge anything that is on the branch, so it looks first, and merges that commit.
		let checked: string | undefined;
		if (t.forSomeone) {
			const r = await vouch(t.forSomeone.checks, repo, number, commit);
			if ('why' in r)
				return {
					kind: 'pending',
					commit,
					pr: number,
					message,
					baseOid,
					reason: sayCode('edit.needs_merger', { why: r.why })
				};
			checked = r.sha;
		}
		const merged = await merge(checked);
		let why = merged.body?.message ?? `status ${merged.status}`;
		let sha = ok(merged.status) ? merged.body!.sha! : null;
		if (sha === null && t.approver && wantsReview(why)) {
			const r = await approveAndMerge(t.approver, repo, number, merge, commit);
			if ('merged' in r) sha = r.merged;
			else why = sayCode('approve.failed', { github: why, why: r.why });
		}
		if (sha !== null) {
			await gh.send('DELETE', `${repo}/git/refs/heads/${EDIT_BRANCH}`);
			return { kind: 'merged', commit: sha, pr: number, message, baseOid };
		}
		return {
			kind: 'pending',
			commit,
			pr: number,
			message,
			baseOid,
			reason: sayCode('github.merge_refused', { why })
		};
	}
	return { kind: 'pending', commit, pr: pr.number, message, baseOid, reason: 'auto_merge is off' };
}

/** One commit on the edits branch that moves a blob, from the head it was read at (PM42 §6.4). */
async function moveFile(
	gh: GitHubClient,
	repo: string,
	head: string,
	from: string,
	to: string,
	blob: string,
	message: string
): Promise<{ sha: string } | { status: number; body: unknown }> {
	const parent = await gh.send<{ tree: { sha: string } }>('GET', `${repo}/git/commits/${head}`);
	if (!ok(parent.status)) return parent;
	const file = { mode: '100644', type: 'blob' };
	const tree = await gh.send<{ sha: string }>('POST', `${repo}/git/trees`, {
		base_tree: parent.body.tree.sha,
		tree: [
			{ path: to, ...file, sha: blob },
			{ path: from, ...file, sha: null }
		]
	});
	if (!ok(tree.status)) return tree;
	const made = await gh.send<{ sha: string }>('POST', `${repo}/git/commits`, {
		message,
		tree: tree.body.sha,
		parents: [head]
	});
	if (!ok(made.status)) return made;
	// Not forced: refused if the branch has moved since `head`.
	const ref = await gh.send('PATCH', `${repo}/git/refs/heads/${EDIT_BRANCH}`, {
		sha: made.body.sha,
		force: false
	});
	return ok(ref.status) ? { sha: made.body.sha } : ref;
}

/** The PR's body: the edits it holds, newest last (§10.3 step 5). */
export function prBody(edits: { message: string; by: string | null; at: string }[]): string {
	return [
		'Edits made in Project Magic, on the `projectmagic` branch. Each line is one edit.',
		'',
		...edits.map(
			(e) => `- ${e.message} (${e.by ?? 'unknown'}, ${e.at.slice(0, 16).replace('T', ' ')})`
		)
	].join('\n');
}
