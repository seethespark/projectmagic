// The App's approval (PM71) against a stand-in for GitHub's reviews and merge rules.
import { describe, expect, it } from 'vitest';
import { APPROVAL_BODY, approveAndMerge, withdraw, type Approver } from './approve.ts';
import type { GitHubClient } from './github-client.ts';

class Hub implements GitHubClient {
	head = 'c1';
	commits = ['c1'];
	files = ['backlog.md'];
	config: string | null = null;
	checksFail = false;
	/** Merges refused before an approval counts. */
	lag = 0;
	/** Reads of the pull request that still show the old head. */
	stale = 0;
	refuseApproval = false;
	refuseDismissal = false;
	/** Someone pushes as soon as the approval is given. */
	pushed = false;
	tries = 0;
	dieOnMerge = false;
	merged: string | null = null;
	reviews: { id: number; state: string; body: string; user: { type: string } }[] = [];
	graphql = async () => Promise.reject(new Error('unused'));
	rest = async () => Promise.reject(new Error('unused'));
	async send<T>(method: string, path: string, body?: unknown) {
		const b = body as Record<string, string>;
		const p = path.replace('/repos/o/r', '').split('?')[0];
		const r = (status: number, x: unknown) => ({ status, body: x as T });
		if (method === 'GET' && p === '/pulls/7') {
			const sha = this.stale-- > 0 ? 'old' : this.head;
			return r(200, {
				state: 'open',
				draft: false,
				changed_files: this.files.length,
				commits: this.commits.length,
				head: { ref: 'projectmagic', sha, repo: { full_name: 'o/r' } },
				base: { ref: 'main', repo: { full_name: 'o/r', default_branch: 'main' } }
			});
		}
		if (p === '/pulls/7/files')
			return r(
				200,
				this.files.map((filename) => ({ filename, status: 'modified' }))
			);
		if (p === '/pulls/7/commits')
			return r(
				200,
				this.commits.map((sha) => ({ sha }))
			);
		if (p === '/contents/.projectmagic.yml') {
			expect(path).toContain('ref=main');
			return this.config === null
				? r(404, {})
				: r(200, { content: Buffer.from(this.config).toString('base64') });
		}
		if (method === 'GET' && p === '/pulls/7/reviews') return r(200, this.reviews);
		if (method === 'POST' && p === '/pulls/7/reviews') {
			if (this.refuseApproval) return r(422, { message: 'Can not approve your own pull request' });
			expect(b.commit_id).toBe(this.head);
			this.reviews.push({ id: 1, state: 'APPROVED', body: b.body, user: { type: 'Bot' } });
			if (this.pushed) this.head = 'theirs';
			return r(200, { id: 1 });
		}
		const d = p.match(/reviews\/(\d+)\/dismissals$/);
		if (d) {
			if (this.refuseDismissal) return r(403, {});
			this.reviews.find((x) => x.id === Number(d[1]))!.state = 'DISMISSED';
			return r(200, {});
		}
		throw new Error(`no route for ${method} ${p}`);
	}
	/** The person's merge, under main's protection. */
	merge = async (sha: string) => {
		this.tries++;
		if (this.dieOnMerge) throw new Error('GitHub 502');
		if (sha !== this.head)
			return {
				status: 409,
				body: { message: 'Head branch was modified. Review and try the merge again.' }
			};
		if (!this.reviews.some((x) => x.state === 'APPROVED') || this.lag-- > 0)
			return { status: 405, body: { message: 'At least 1 approving review is required' } };
		if (this.checksFail)
			return { status: 405, body: { message: 'Required status check "ci" is expected.' } };
		this.merged = sha;
		return { status: 200, body: { sha: 'squashed' } };
	};
}

const setUp = (over: Partial<Approver> = {}) => {
	const hub = new Hub();
	const marks: boolean[] = [];
	const a: Approver = {
		app: hub,
		allowed: async () => true,
		ours: async (shas) => shas.filter((s) => s.startsWith('c')),
		mark: async (_, standing) => void marks.push(standing),
		sleep: async () => {},
		...over
	};
	const run = (expected: string | null = 'c1') =>
		approveAndMerge(a, '/repos/o/r', 7, hub.merge, expected);
	return { hub, marks, run };
};
const standing = (hub: Hub) => hub.reviews.filter((r) => r.state === 'APPROVED').length;

describe('approveAndMerge', () => {
	it('approves the commit it checked, and the person’s merge goes ahead', async () => {
		const { hub, marks, run } = setUp();
		hub.stale = 1;
		hub.lag = 1;
		expect(await run()).toEqual({ merged: 'squashed' });
		expect(hub.merged).toBe('c1');
		expect(marks).toEqual([true, false]);
	});

	it('never approves for someone who may not edit, another’s commit, or another file', async () => {
		const no = setUp({ allowed: async () => false });
		expect(await no.run()).toMatchObject({ why: expect.stringMatching(/no longer edit/) });
		const theirs = setUp();
		theirs.hub.commits = ['x9', 'c1'];
		expect(await theirs.run()).toMatchObject({ why: expect.stringMatching(/x9 was not made/) });
		const file = setUp();
		file.hub.files = ['backlog.md', 'AGENTS.md'];
		expect(await file.run()).toEqual({ why: 'AGENTS.md needs a person’s review' });
		for (const t of [no, theirs, file]) {
			expect(t.hub.reviews).toEqual([]);
			expect(t.marks).toEqual([]);
		}
	});

	it('takes the file names from main’s configuration', async () => {
		const { hub, run } = setUp();
		hub.config = 'backlog: docs/work.md\n';
		expect(await run()).toEqual({ why: 'backlog.md needs a person’s review' });
		hub.files = ['docs/work.md'];
		expect(await run()).toEqual({ merged: 'squashed' });
	});

	it('stops when the branch isn’t at the commit just made', async () => {
		const { hub, run } = setUp();
		hub.head = 'c2';
		hub.commits = ['c1', 'c2'];
		expect(await run('c1')).toEqual({ why: 'the branch has moved' });
		expect(hub.reviews).toEqual([]);
		// The Merge button names no commit: what is there now is checked and merged.
		expect(await run(null)).toEqual({ merged: 'squashed' });
	});

	it('withdraws the approval when the merge is refused or fails', async () => {
		const refused = setUp();
		refused.hub.checksFail = true;
		expect(await refused.run()).toMatchObject({ why: expect.stringMatching(/status check/) });
		const died = setUp();
		died.hub.dieOnMerge = true;
		await expect(died.run()).rejects.toThrow('502');
		for (const t of [refused, died]) {
			expect(t.hub.reviews).toHaveLength(1);
			expect(standing(t.hub)).toBe(0);
			expect(t.marks).toEqual([true, false]);
		}
	});

	it('withdraws at once when someone pushes after the approval', async () => {
		const { hub, marks, run } = setUp();
		hub.pushed = true;
		expect(await run()).toMatchObject({ why: expect.stringMatching(/was modified/) });
		expect(hub.tries).toBe(1);
		expect(standing(hub)).toBe(0);
		expect(marks).toEqual([true, false]);
	});

	it('stays marked when it can’t withdraw, so the next sync tries again', async () => {
		const { hub, marks, run } = setUp();
		hub.checksFail = true;
		hub.refuseDismissal = true;
		await run();
		expect(marks).toEqual([true]);
	});

	it('says so when GitHub refuses the approval', async () => {
		const { hub, marks, run } = setUp();
		hub.refuseApproval = true;
		expect(await run()).toMatchObject({ why: expect.stringMatching(/your own pull request/) });
		expect(marks).toEqual([true, false]);
	});
});

it('withdraws only its own approvals', async () => {
	const { hub } = setUp();
	hub.reviews = [
		{ id: 1, state: 'APPROVED', body: 'Fine', user: { type: 'User' } },
		{ id: 2, state: 'APPROVED', body: APPROVAL_BODY, user: { type: 'Bot' } },
		{ id: 3, state: 'APPROVED', body: 'Other bot', user: { type: 'Bot' } }
	];
	expect(await withdraw(hub, '/repos/o/r', 7)).toBe(true);
	expect(hub.reviews.map((r) => r.state)).toEqual(['APPROVED', 'DISMISSED', 'APPROVED']);
});
