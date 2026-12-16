import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decide } from './decide.mjs';

const pr = (over = {}) => ({
	state: 'open',
	draft: false,
	changed_files: 1,
	commits: 1,
	head: { ref: 'projectmagic', sha: 'ours1', repo: { full_name: 'o/r' } },
	base: { ref: 'main', repo: { full_name: 'o/r', default_branch: 'main' } },
	...over
});
const file = (filename, status = 'modified') => ({ filename, status });
const PATHS = ['backlog.md', 'bugs.md', 'epics.md', 'PROGRESS.md'];
const ask = (p, f, { commits = ['ours1'], paths = PATHS, ours = ['ours1', 'ours2'] } = {}) =>
	decide(p, f, commits.map((sha) => ({ sha })), { paths, ours });
const refused = (p, f, why, known) => assert.match(ask(p, f, known).why ?? 'was allowed', why);

test('an edit to the backlog is allowed', () => {
	assert.deepEqual(ask(pr(), [file('backlog.md')]), { ok: true });
	assert.deepEqual(ask(pr(), [file('epics.md', 'added')]), { ok: true });
});
test('any other file needs a review, even beside an allowed one', () => {
	for (const f of ['AGENTS.md', '.projectmagic.yml', '.github/workflows/ci.yml', 'docs/backlog.md'])
		refused(pr({ changed_files: 2 }), [file('backlog.md'), file(f)], /needs a review/);
});
test('names are matched exactly', () => {
	refused(pr(), [file('Backlog.md')], /needs a review/);
	refused(pr(), [file('backlog.md/x')], /needs a review/);
});
test('removing or renaming is refused', () => {
	refused(pr(), [file('backlog.md', 'removed')], /removed/);
	refused(pr(), [file('backlog.md', 'renamed')], /renamed/);
});
test('a fork, or a deleted fork, is refused', () => {
	refused(pr({ head: { ref: 'projectmagic', repo: { full_name: 'x/r' } } }), [file('backlog.md')], /fork/);
	refused(pr({ head: { ref: 'projectmagic', repo: null } }), [file('backlog.md')], /fork/);
});
test('another branch, base, state or a draft is refused', () => {
	refused(pr({ head: { ref: 'feat/x', repo: { full_name: 'o/r' } } }), [file('backlog.md')], /projectmagic/);
	refused(pr({ base: { ...pr().base, ref: 'release' } }), [file('backlog.md')], /default branch/);
	refused(pr({ state: 'closed' }), [file('backlog.md')], /not open/);
	refused(pr({ draft: true }), [file('backlog.md')], /draft/);
});
test('an empty or cut-off file list is refused', () => {
	refused(pr({ changed_files: 0 }), [], /no files/);
	refused(pr({ changed_files: 4000 }), [file('backlog.md')], /incomplete/);
});
test("the files are the project's own, not the usual names", () => {
	const paths = ['docs/backlog.md'];
	assert.deepEqual(ask(pr(), [file('docs/backlog.md')], { paths }), { ok: true });
	refused(pr(), [file('PROGRESS.md')], /needs a review/, { paths });
});
const at = (sha, commits) => pr({ commits, head: { ...pr().head, sha } });
test('several edits on one pull request are allowed', () => {
	const commits = ['ours1', 'ours2'];
	assert.deepEqual(ask(at('ours2', 2), [file('backlog.md')], { commits }), { ok: true });
});
test("someone else's commit is refused, on top or underneath", () => {
	const by = /not written by Project Magic/;
	refused(at('theirs', 2), [file('backlog.md')], by, { commits: ['ours1', 'theirs'] });
	refused(at('ours1', 2), [file('backlog.md')], by, { commits: ['theirs', 'ours1'] });
});
test('a missing, cut-off or out-of-date commit list is refused', () => {
	refused(pr({ commits: 0 }), [file('backlog.md')], /no commits/, { commits: [] });
	refused(pr({ commits: 300 }), [file('backlog.md')], /commits is incomplete/);
	refused(at('newer', 1), [file('backlog.md')], /moved/);
});
