// Acceptance (PM68) against a real Postgres and a stand-in for GitHub: the commit, the record, and
// when a rule accepts an item by itself. Skipped unless TEST_DATABASE_URL is set (see ops.db.test.ts).
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaults, type Config } from '#lib/core/config.ts';
import { freshSchema, testSql } from './test-database.ts';

const url = process.env.TEST_DATABASE_URL;
const sql = testSql('accept_db');

/** One repository on GitHub: a file each, and who wrote. */
const hub = vi.hoisted(() => ({
	files: {} as Record<string, string>,
	commits: [] as { as: string; message: string }[],
	refuse: false
}));
const client = vi.hoisted(() => (as: string) => ({
	graphql: async () => ({}),
	rest: async () => ({ body: [], next: null }),
	send: async (method: string, path: string, body: Record<string, string> = {}) => {
		const file = path.match(/\/contents\/([^?]+)/)?.[1];
		const sha = (t: string) => `sha${t.length}`;
		if (method === 'GET' && path.endsWith('/git/ref/heads/main'))
			return { status: 200, body: { object: { sha: 'm' } } };
		if (method === 'GET' && path.includes('/git/ref/')) return { status: 404, body: {} };
		if (method === 'GET' && path.includes('/pulls?')) return { status: 200, body: [] };
		if (method === 'GET' && file)
			return {
				status: 200,
				body: {
					sha: sha(hub.files[file]),
					content: Buffer.from(hub.files[file]).toString('base64')
				}
			};
		if (method === 'PUT' && file) {
			if (hub.refuse) return { status: 403, body: { message: 'no' } };
			hub.files[file] = Buffer.from(body.content, 'base64').toString('utf8');
			hub.commits.push({ as, message: body.message });
			return { status: 200, body: { commit: { sha: 'c' } } };
		}
		if (method === 'POST' && path.endsWith('/pulls')) return { status: 201, body: { number: 50 } };
		return { status: 200, body: { sha: 'merged' } };
	}
}));

vi.mock('./db.ts', () => ({ db: () => sql }));
vi.mock('./github-app.ts', () => ({ installationClient: () => client('app') }));
vi.mock('./user-token.ts', () => ({
	userClient: (id: string) => client(`user ${id}`),
	ReauthRequired: class extends Error {}
}));
vi.mock('./sync-runner.ts', () => ({ syncUntil: async () => true }));
vi.mock('@vercel/functions', () => ({ waitUntil: () => {} }));
vi.mock('$app/env/private', () => ({ INFERENCE_DAILY_TOKEN_LIMIT: 50000 }));

const BACKLOG = `# Backlog

## Now

### AA1 Tidy the queries
**Status:** built · **Waiting:** Sam's check · **Change:** routine

Text.

### AA2 A new page
**Status:** built · **Waiting:** Sam's check · **Change:** customer

### AA3 The terms
**Status:** built · **Waiting:** the lawyer's read · **Change:** routine

### AA4 Another tidy
**Status:** built · **Change:** routine

### AA5 Sign-in
**Status:** built · **Change:** reviewed
`;
const BUGS = `# Bugs

### BUG1 A slow test
**Status:** built · **Type:** bug · **Change:** routine
`;

let project = '';
let user = '';

/** Migrates a clean schema, and stores the project as a sync would have. */
async function setUp(config: Partial<Config> = {}) {
	vi.resetModules();
	hub.files = { 'backlog.md': BACKLOG, 'bugs.md': BUGS };
	hub.commits = [];
	hub.refuse = false;
	await freshSchema('accept_db', sql!);
	const [u] =
		await sql!`insert into account (github_id, github_login, refresh_token_enc) values (1, 'sam-lee', 'x') returning account_id as id`;
	const [t] =
		await sql!`insert into tenant (slug, name, status) values ('acme', 'Acme', 'active') returning tenant_id as id`;
	await sql!`insert into tenant_membership (tenant_id, account_id, role, source) values (${t.id}, ${u.id}, 'admin', 'signup')`;
	const [ins] =
		await sql!`insert into installation (github_installation_id, tenant_id, github_account_login) values (99, ${t.id}, 'acme') returning installation_id`;
	const cfg = { ...defaults({ name: 'web', defaultBranch: 'main' }), ...config };
	const [p] =
		await sql!`insert into project (github_repo_id, owner, repo, installation_id, tenant_id, config_json, last_sync_at)
		values (10, 'acme', 'web', ${ins.installation_id}, ${t.id}, ${sql!.json(JSON.parse(JSON.stringify(cfg)))}, now()) returning project_id as id`;
	project = String(p.id);
	user = String(u.id);
	await store();
	for (const [n, ids, ci] of [
		[1, ['AA1', 'AA2', 'AA3', 'BUG1'], 'success'],
		[2, ['AA4'], 'failure'],
		[3, ['AA5'], 'success']
	] as const)
		await pr(n, [...ids], ci);
}

/** What a sync caches of main's files. */
async function store() {
	const { parseBlob, PARSER_VERSION } = await import('./sync.ts');
	await sql!`delete from cache.branch`;
	await sql!`delete from cache.branch_file`;
	await sql!`insert into cache.branch (project_id, name, head_oid, committed_at, ahead, behind, active, pr_json)
		values (${project}, 'main', 'm', now(), 0, 0, true, ${sql!.json({ message: '', prs: [] })})`;
	for (const [path, text] of Object.entries(hub.files)) {
		const oid = `${path}-${hub.commits.length}`;
		await sql!`insert into cache.branch_file (project_id, branch_name, path, oid) values (${project}, 'main', ${path}, ${oid})`;
		await sql!`insert into cache.blob_parse (oid, kind, parser_version, parsed_json) values (${oid}, 'backlog', ${PARSER_VERSION},
			${sql!.json(JSON.parse(JSON.stringify(parseBlob('backlog', text, 'web', 'main'))))}) on conflict do nothing`;
	}
	await sql!`update project set last_sync_at = now()`;
}

async function pr(number: number, backlog: string[], ci: string, approvals: string[] = []) {
	const evidence = { additions: 1, deletions: 0, files: 1, preview: null, ci, approvals };
	await sql!`insert into cache.delivery_event (project_id, kind, key, at, data) values (${project}, 'pr', ${String(number)}, now(),
		${sql!.json({ title: 't', backlog, evidence })})
		on conflict (project_id, kind, key) do update set data = excluded.data`;
}

const log = () =>
	sql!`select item_id, op, account_id as user_id, rule, error from edit_attempt order by item_id, edit_attempt_id`.then(
		(rows) => rows.map((r) => ({ ...r, user_id: r.user_id && String(r.user_id) }))
	);
const auto = async () => (await import('./accept.ts')).acceptByRule(project);

describe.skipIf(!url)('acceptance (PM68)', () => {
	beforeEach(() => setUp({ accept: 'internal', acceptAuto: true }));
	afterAll(async () => {
		await sql?.end();
	});

	it('accepts by itself only what the rule covers with CI passed, as the App, and records the rule', async () => {
		expect(await auto()).toBe(2);
		expect(hub.files['backlog.md']).toContain(
			'### AA1 Tidy the queries\n**Status:** done · **Change:** routine'
		);
		for (const id of ['AA2', 'AA3', 'AA4', 'AA5'])
			expect(hub.files['backlog.md'].split(`### ${id} `)[1].split('\n')[1]).toContain('built');
		expect(hub.files['bugs.md']).toContain('**Status:** done');
		expect(hub.commits).toEqual([
			{ as: 'app', message: 'Backlog: accept AA1 (by the accept setting)' },
			{ as: 'app', message: 'Backlog: accept BUG1 (by the accept setting)' }
		]);
		const rule = 'accept: internal (routine)';
		expect(await log()).toEqual([
			{ item_id: 'AA1', op: 'accept', user_id: null, rule, error: null },
			{ item_id: 'BUG1', op: 'accept', user_id: null, rule, error: null }
		]);
		const { acceptances } = await import('./accept.ts');
		expect((await acceptances(project)).map((a) => [a.itemId, a.by, a.rule])).toContainEqual([
			'AA1',
			null,
			rule
		]);
	});

	it('accepts a reviewed item once a person has approved its pull request', async () => {
		await pr(3, ['AA5'], 'success', ['sam-lee']);
		expect(await auto()).toBe(3);
		expect((await log()).find((r) => (r as { item_id?: string }).item_id === 'AA5')).toMatchObject({
			rule: 'accept: internal (approved by @sam-lee in PR #3)'
		});
	});

	it('does nothing unless it is turned on, or while the tenant isn’t active', async () => {
		await setUp({ accept: 'internal' });
		expect(await auto()).toBe(0);
		await setUp({ accept: 'none', acceptAuto: true });
		expect(await auto()).toBe(0);
		await setUp({ accept: 'all', acceptAuto: true });
		await sql!`update tenant set status = 'suspended'`;
		expect(await auto()).toBe(0);
		expect(hub.commits).toEqual([]);
	});

	it('leaves an item alone that has an unsaved edit, or that changed on GitHub since', async () => {
		await sql!`insert into pending_edit (project_id, account_id, file, item_id, op, base)
			values (${project}, ${user}, 'bugs.md', 'BUG1', ${sql!.json({ op: 'remove', id: 'BUG1' })}, null)`;
		hub.files['backlog.md'] = BACKLOG.replace('Text.', 'Text, sent back.');
		expect(await auto()).toBe(0);
		expect(hub.commits).toEqual([]);
	});

	it('doesn’t accept an item again the same day, when someone has sent it back', async () => {
		await auto();
		hub.files = { 'backlog.md': BACKLOG, 'bugs.md': BUGS };
		await store();
		expect(await auto()).toBe(0);
		await sql!`update edit_attempt set created_at = now() - interval '2 days'`;
		expect(await auto()).toBe(2);
	});

	it('records a refusal and doesn’t try again straight away', async () => {
		hub.refuse = true;
		expect(await auto()).toBe(0);
		expect((await log()).every((r) => (r as { error?: string }).error)).toBe(true);
		const n = (await log()).length;
		hub.refuse = false;
		await auto();
		const after = (await log()).filter((r) => (r as { item_id?: string }).item_id === 'AA1');
		expect(after).toHaveLength(1);
		expect(n).toBeGreaterThan(0);
	});

	it('runs one at a time, and frees its claim', async () => {
		await sql!`update project set accept_claimed_at = now()`;
		expect(await auto()).toBe(0);
		await sql!`update project set accept_claimed_at = now() - interval '4 minutes'`;
		expect(await auto()).toBe(2);
		const [r] = await sql!`select accept_claimed_at from project`;
		expect(r.accept_claimed_at).toBeNull();
	});

	it('reads a late approval, only for the items that wait for one', async () => {
		const { refreshApprovals } = await import('./delivery-sync.ts');
		const asked: number[] = [];
		const gh = {
			graphql: async (_: string, v: { number: number }) => {
				asked.push(v.number);
				const author = { __typename: 'User', login: 'sam-lee' };
				const nodes = [{ state: 'APPROVED', author }];
				return { repository: { pullRequest: { latestOpinionatedReviews: { nodes } } } };
			}
		} as never;
		await refreshApprovals(gh, sql!, project, '/repos/acme/web', []);
		await refreshApprovals(gh, sql!, project, '/repos/acme/web', ['AA5']);
		expect(asked).toEqual([3]);
		expect(await auto()).toBe(3);
	});

	it('accepts several as a person in one commit, under their name and the rule', async () => {
		const { edits } = await import('./edits.ts');
		const { loadProjectState } = await import('./project-state.ts');
		const { projectById } = await import('./projects.ts');
		const s = await loadProjectState(project, { pending: false });
		const items = s.items.filter((i) => ['AA1', 'AA4'].includes(i.id));
		const out = await edits.accept(
			(await projectById(project))!,
			{ id: user, githubLogin: 'sam-lee' } as never,
			items.map((item) => ({ item, rule: 'accept: internal (routine)' }))
		);
		expect(out).toMatchObject({ saved: 2, conflicts: 0, pending: false });
		expect(hub.commits).toEqual([{ as: `user ${user}`, message: 'Backlog: accept AA1, AA4' }]);
		expect((await log()).map((r) => r.user_id)).toEqual([user, user]);
	});

	const counted = async () =>
		(
			await sql!<{ event: string; outcome: string; count: number }[]>`
				select event, outcome, count from feature_event_day order by event, outcome`
		).map((r) => `${r.event} ${r.outcome} ${r.count}`);

	const picks = async (ids: string[]) => {
		const { loadProjectState } = await import('./project-state.ts');
		const s = await loadProjectState(project, { pending: false });
		return s.items
			.filter((i) => ids.includes(i.id))
			.map((item) => ({ item, rule: 'accept: internal (routine)' }));
	};

	it('counts each item accepted on the Accept page, or by the rule (PM97)', async () => {
		const { edits } = await import('./edits.ts');
		const { projectById } = await import('./projects.ts');
		const by = { id: user, githubLogin: 'sam-lee' } as never;
		await edits.accept((await projectById(project))!, by, await picks(['AA2']));
		await edits.accept((await projectById(project))!, null, await picks(['AA1', 'AA4']));
		expect(await counted()).toEqual(['item.accepted person 1', 'item.accepted rule 2']);
	});

	it('counts a batched edit once, when it is made, and never its save as an acceptance (PM97)', async () => {
		await setUp({ batchEdits: true });
		await sql!`update account set batch_edits = true`;
		const { edits } = await import('./edits.ts');
		const { projectById } = await import('./projects.ts');
		const by = { id: user, githubLogin: 'sam-lee', label: '@sam-lee' } as never;
		const p = (await projectById(project))!;
		const op = {
			op: 'comment',
			id: 'AA2',
			by: '@sam-lee',
			date: '2026-12-22',
			text: 'No'
		} as const;
		expect((await edits.edit(by, p, op, null)).kind).toBe('queued');
		expect(await edits.savePending(p)).toMatchObject({ saved: 1 });
		expect(await counted()).toEqual(['item.changed comment 1']);
	});
});
