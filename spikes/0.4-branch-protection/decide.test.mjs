import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decide } from './decide.mjs';

const pr = (over = {}) => ({
	state: 'open',
	draft: false,
	changed_files: 1,
	head: { ref: 'projectmagic', repo: { full_name: 'o/r' } },
	base: { ref: 'main', repo: { full_name: 'o/r', default_branch: 'main' } },
	...over
});
const file = (filename, status = 'modified') => ({ filename, status });
const refused = (p, f, why) => assert.match(decide(p, f).why ?? 'was allowed', why);

test('an edit to the backlog is allowed', () => {
	assert.deepEqual(decide(pr(), [file('backlog.md')]), { ok: true });
	assert.deepEqual(decide(pr(), [file('epics.md', 'added')]), { ok: true });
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
