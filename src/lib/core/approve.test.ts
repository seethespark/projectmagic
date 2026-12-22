import { describe, expect, it } from 'vitest';
import { mayApprove, reviewFreePaths, wantsReview, type PullFacts } from './approve.ts';
import { defaults } from './config.ts';
import { say } from '#lib/text.ts';

const pr = (over: Partial<PullFacts> = {}): PullFacts => ({
	state: 'open',
	draft: false,
	changed_files: 1,
	commits: 1,
	head: { ref: 'projectmagic', sha: 'ours1', repo: { full_name: 'o/r' } },
	base: { ref: 'main', repo: { full_name: 'o/r', default_branch: 'main' } },
	...over
});
const PATHS = ['backlog.md', 'bugs.md', 'epics.md', 'PROGRESS.md'];
const ask = (
	p: PullFacts,
	files: string[],
	{ commits = ['ours1'], paths = PATHS, status = 'modified' } = {}
) => {
	const d = mayApprove(
		p,
		files.map((filename) => ({ filename, status })),
		commits.map((sha) => ({ sha })),
		{ paths, ours: ['ours1', 'ours2'] }
	);
	return d.ok ? 'ok' : say(d.why);
};
const at = (sha: string, commits: number) => pr({ commits, head: { ...pr().head, sha } });

describe('what the App may approve (PM71)', () => {
	it('allows one or several edits to the project’s files', () => {
		expect(ask(pr(), ['backlog.md'])).toBe('ok');
		expect(ask(pr(), ['epics.md'], { status: 'added' })).toBe('ok');
		expect(ask(at('ours2', 2), ['backlog.md'], { commits: ['ours1', 'ours2'] })).toBe('ok');
		expect(ask(pr(), ['docs/backlog.md'], { paths: ['docs/backlog.md'] })).toBe('ok');
	});
	it('leaves any other file to a person, even beside an allowed one', () => {
		for (const f of ['AGENTS.md', '.projectmagic.yml', '.github/workflows/ci.yml', 'Backlog.md'])
			expect(ask(pr({ changed_files: 2 }), ['backlog.md', f])).toBe(`${f} needs a person’s review`);
	});
	it('refuses a removed or renamed file', () => {
		expect(ask(pr(), ['backlog.md'], { status: 'removed' })).toMatch(/removed/);
		expect(ask(pr(), ['backlog.md'], { status: 'renamed' })).toMatch(/renamed/);
	});
	it('refuses a fork, another branch or base, a draft and a closed pull request', () => {
		const head = pr().head;
		expect(ask(pr({ head: { ...head, repo: { full_name: 'x/r' } } }), ['backlog.md'])).toMatch(
			/fork/
		);
		expect(ask(pr({ head: { ...head, repo: null } }), ['backlog.md'])).toMatch(/fork/);
		expect(ask(pr({ head: { ...head, ref: 'feat/x' } }), ['backlog.md'])).toMatch(/projectmagic/);
		expect(ask(pr({ base: { ...pr().base, ref: 'rel' } }), ['backlog.md'])).toMatch(/default/);
		expect(ask(pr({ draft: true }), ['backlog.md'])).toMatch(/draft/);
		expect(ask(pr({ state: 'closed' }), ['backlog.md'])).toMatch(/not open/);
	});
	it('refuses someone else’s commit, on top or underneath', () => {
		const by = /not made by a person in Project Magic/;
		expect(ask(at('theirs', 2), ['backlog.md'], { commits: ['ours1', 'theirs'] })).toMatch(by);
		expect(ask(at('ours1', 2), ['backlog.md'], { commits: ['theirs', 'ours1'] })).toMatch(by);
	});
	it('refuses lists that are empty, cut off or out of date', () => {
		expect(ask(pr({ changed_files: 0 }), [])).toMatch(/no files/);
		expect(ask(pr({ changed_files: 4000 }), ['backlog.md'])).toMatch(/files is incomplete/);
		expect(ask(pr({ commits: 0 }), ['backlog.md'], { commits: [] })).toMatch(/no commits/);
		expect(ask(pr({ commits: 300 }), ['backlog.md'])).toMatch(/commits is incomplete/);
		expect(ask(at('newer', 1), ['backlog.md'])).toMatch(/moved/);
	});
});

it('never frees the settings or workflows, whatever the configuration names', () => {
	const c = defaults({ name: 'r', defaultBranch: 'main' });
	expect(reviewFreePaths({ ...c, bugs: null })).toEqual([
		'backlog.md',
		'BACKLOG.md',
		'epics.md',
		'PROGRESS.md'
	]);
	expect(
		reviewFreePaths({
			...c,
			backlog: ['.github/workflows/ci.yml'],
			bugs: '.projectmagic.yml',
			epics: null,
			progress: null
		})
	).toEqual([]);
});

it('knows a missing review from GitHub’s other refusals', () => {
	expect(wantsReview('At least 1 approving review is required by reviewers.')).toBe(true);
	expect(wantsReview('Required status check "ci" is expected.')).toBe(false);
	expect(wantsReview('Pull Request is not mergeable')).toBe(false);
	for (const b of ['Head', 'Base'])
		expect(wantsReview(`${b} branch was modified. Review and try the merge again.`)).toBe(false);
});
