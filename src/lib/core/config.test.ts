import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_DOCS, isProductionEnvironment, parseConfig } from './config.ts';
import { fixture } from './fixtures.ts';

const repo = { name: 'orchard', defaultBranch: 'main' };

describe('parseConfig', () => {
	it('gives the defaults when there is no file', () => {
		const { config, warnings } = parseConfig(null, repo);
		expect(warnings).toEqual([]);
		expect(config).toEqual({
			name: 'orchard',
			backlog: ['backlog.md', 'BACKLOG.md'],
			progress: 'PROGRESS.md',
			epics: 'epics.md',
			bugs: 'bugs.md',
			bugPrefix: 'BUG',
			docs: DEFAULT_DOCS,
			docsExclude: [],
			main: 'main',
			activeBranchDays: 30,
			stallHours: 24,
			newIdPrefix: null,
			autoMerge: true,
			batchEdits: true,
			inference: true,
			accept: 'none',
			acceptApproval: 'review',
			acceptAuto: false,
			productionEnvironments: ['Production*']
		});
	});

	it('reads every key', () => {
		const { config, warnings } = parseConfig(
			`name: Orchard
backlog: docs/BACKLOG.md
progress: null
epics: planning/epics.md
bugs: planning/bugs.md
bug_prefix: DEF
docs: [README.md]
docs_exclude: [specs/archive/**]
main: trunk
active_branch_days: 14
stall_hours: 48
new_id_prefix: BP
auto_merge: false
batch_edits: false
accept: internal
accept_approval: merge
accept_auto: true
production_environments: ["Production – orchard-web"]
`,
			repo
		);
		expect(warnings).toEqual([]);
		expect(config).toEqual({
			name: 'Orchard',
			backlog: ['docs/BACKLOG.md'],
			progress: null,
			epics: 'planning/epics.md',
			bugs: 'planning/bugs.md',
			bugPrefix: 'DEF',
			docs: ['README.md'],
			docsExclude: ['specs/archive/**'],
			main: 'trunk',
			activeBranchDays: 14,
			stallHours: 48,
			newIdPrefix: 'BP',
			autoMerge: false,
			batchEdits: false,
			inference: true,
			accept: 'internal',
			acceptApproval: 'merge',
			acceptAuto: true,
			productionEnvironments: ['Production – orchard-web']
		});
	});

	it('never turns automatic acceptance on from a bad value (PM68)', () => {
		const bad = parseConfig('accept_auto: "yes"\naccept_approval: anyone\n', repo);
		expect(bad.config.acceptAuto).toBe(false);
		expect(bad.config.acceptApproval).toBe('review');
		expect(bad.warnings).toHaveLength(2);
	});
	it('reads accept: none, internal and all, and falls back on a bad value (PM72)', () => {
		expect(parseConfig('accept: none\n', repo).config.accept).toBe('none');
		expect(parseConfig('accept: internal\n', repo).config.accept).toBe('internal');
		expect(parseConfig('accept: all\n', repo).config.accept).toBe('all');
		expect(parseConfig('', repo).config.accept).toBe('none');
		const bad = parseConfig('accept: sometimes\n', repo);
		expect(bad.config.accept).toBe('none');
		expect(bad.warnings).toEqual([
			"accept should be 'none', 'internal' or 'all'; using the default"
		]);
	});

	it('reads inference: false, the opt-out from model-inferred statuses (PM3)', () => {
		expect(parseConfig('inference: false\n', repo).config.inference).toBe(false);
		const bad = parseConfig('inference: "no"\n', repo);
		expect(bad.config.inference).toBe(true);
		expect(bad.warnings).toEqual(['inference should be true or false; using the default']);
	});

	it('reads bugs and bug_prefix, and falls back on bad values (PM29)', () => {
		expect(parseConfig('bugs: null\n', repo).config.bugs).toBeNull();
		const bad = parseConfig('bugs: 3\nbug_prefix: bug\n', repo);
		expect(bad.config).toMatchObject({ bugs: 'bugs.md', bugPrefix: 'BUG' });
		expect(bad.warnings).toEqual([
			'bugs should be a path or null; using the default',
			'bug_prefix should be one to four capital letters; using the default'
		]);
	});

	it('falls back per key, with a warning for each bad value and unknown key', () => {
		const { config, warnings } = parseConfig(
			'active_branch_days: -3\nnew_id_prefix: bp\nauto_merge: "yes"\ndocs: README.md\ncolour: blue\n',
			repo
		);
		expect(config.activeBranchDays).toBe(30);
		expect(config.newIdPrefix).toBeNull();
		expect(config.autoMerge).toBe(true);
		expect(config.docs).toEqual(DEFAULT_DOCS);
		expect(warnings).toEqual([
			'unknown key colour, ignored',
			'docs should be a list of paths or globs; using the default',
			'active_branch_days should be a whole number of days above 0; using the default',
			'new_id_prefix should be one to four capital letters; using the default',
			'auto_merge should be true or false; using the default'
		]);
	});

	it('survives a broken or empty file', () => {
		const broken = parseConfig('name: [unclosed', repo);
		expect(broken.config.name).toBe('orchard');
		expect(broken.warnings[0]).toMatch(/not valid YAML/);
		expect(parseConfig('', repo).warnings).toEqual([]);
		expect(parseConfig('- a\n- b\n', repo).warnings).toEqual([
			'.projectmagic.yml is not a mapping of keys, so the defaults apply'
		]);
	});

	it.each(['orchard', 'lantern'] as const)('reads %s without warnings', (r) => {
		const { config, warnings } = parseConfig(fixture(r, '.projectmagic.yml'), {
			name: r,
			defaultBranch: 'main'
		});
		expect(warnings).toEqual([]);
		expect(config.newIdPrefix).toBe(r === 'orchard' ? 'BP' : 'LN');
		expect(config.name).toBe(r === 'orchard' ? 'Orchard' : 'Lantern');
	});
});

describe('isProductionEnvironment', () => {
	const { config } = parseConfig(null, repo);
	it.each([
		['Production', true],
		['Production – orchard-web', true],
		['Preview', false],
		['production', false]
	])('%s → %s', (env, want) => expect(isProductionEnvironment(config, env)).toBe(want));
});

it('keeps the file’s text out of the logs', () => {
	const warn = vi.spyOn(process, 'emitWarning').mockImplementation(() => {});
	parseConfig('name: !secret hello', { name: 'x', defaultBranch: 'main' });
	expect(warn).not.toHaveBeenCalled();
	warn.mockRestore();
});
