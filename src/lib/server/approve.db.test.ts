// The App's approval (PM71) through the whole edit path, against a real Postgres and a stand-in for
// GitHub with a protected main. Skipped unless TEST_DATABASE_URL is set (see ops.db.test.ts).
import { readdirSync, readFileSync } from 'node:fs';
import postgres from 'postgres';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaults } from '#lib/core/config.ts';
import { APPROVAL_BODY } from './approve.ts';

const url = process.env.TEST_DATABASE_URL;
const sql = url
	? postgres(url, {
			prepare: false,
			max: 2,
			onnotice: () => {},
			connection: { search_path: 'approve_test' }
		})
	: null;

const BACKLOG =
	'# Backlog\n\n## Now\n\n### AA1 Tidy\n**Status:** todo\n\n### AA2 More\n**Status:** todo\n';
const fresh = () => ({
	text: BACKLOG,
	/** The projectmagic branch's commits, or null when there is no branch. */
	commits: null as string[] | null,
	n: 0,
	mainMoved: false,
	prState: 'none' as 'none' | 'open' | 'closed',
	admin: true,
	approvals: [] as { id: number; state: string; body: string; user: { type: string } }[],
	did: [] as string[]
});
const hub = vi.hoisted(() => ({ s: null as unknown }));
const gh = () => hub.s as ReturnType<typeof fresh>;

const client = (as: string) => ({
	graphql: async () => ({}),
	rest: async () => ({ body: [], next: null }),
	send: async (method: string, path: string, body: Record<string, string> = {}) => {
		const s = gh();
		const p = path.replace('/repos/acme/web', '').split('?')[0];
		const r = (status: number, b: unknown = null) => ({ status, body: b });
		const commit = () => {
			const sha = `c${++s.n}`;
			s.commits!.push(sha);
			return sha;
		};
		const head = () => s.commits!.at(-1)!;
		switch (`${method} ${p}`) {
			case 'GET ':
				return r(200, { permissions: { admin: s.admin } });
			case 'GET /git/ref/heads/main':
				return r(200, { object: { sha: 'm' } });
			case 'GET /git/ref/heads/projectmagic':
				return s.commits ? r(200, { object: { sha: head() } }) : r(404);
			case 'GET /pulls':
				return r(200, s.prState === 'open' && path.includes('state=open') ? [{ number: 7 }] : []);
			case 'POST /git/refs':
				s.commits = [];
				return r(201);
			case 'GET /compare/main...projectmagic':
				return r(200, { ahead_by: 1, behind_by: s.mainMoved ? 1 : 0 });
			case 'POST /merges':
				s.mainMoved = false;
				return r(201, { sha: commit() });
			case 'GET /contents/backlog.md':
				return r(200, { sha: 'b', content: Buffer.from(s.text).toString('base64') });
			case 'GET /contents/.projectmagic.yml':
				return r(404);
			case 'PUT /contents/backlog.md':
				s.text = Buffer.from(body.content, 'base64').toString('utf8');
				return r(200, { commit: { sha: commit() } });
			case 'POST /pulls':
				s.prState = 'open';
				return r(201, { number: 7 });
			case 'PATCH /pulls/7':
				return r(200);
			case 'GET /pulls/7':
				return r(200, {
					state: s.prState,
					draft: false,
					changed_files: 1,
					commits: s.commits?.length ?? 0,
					head: { ref: 'projectmagic', sha: s.commits && head(), repo: { full_name: 'acme/web' } },
					base: { ref: 'main', repo: { full_name: 'acme/web', default_branch: 'main' } }
				});
			case 'GET /pulls/7/files':
				return r(200, [{ filename: 'backlog.md', status: 'modified' }]);
			case 'GET /pulls/7/commits':
				return r(
					200,
					s.commits!.map((sha) => ({ sha }))
				);
			case 'GET /pulls/7/reviews':
				return r(200, s.approvals);
			case 'POST /pulls/7/reviews':
				s.did.push(`${as} approves ${body.commit_id}`);
				s.approvals.push({ id: 1, state: 'APPROVED', body: body.body, user: { type: 'Bot' } });
				return r(200, { id: 1 });
			case 'PUT /pulls/7/reviews/1/dismissals':
				s.approvals[0].state = 'DISMISSED';
				return r(200, {});
			case 'PUT /pulls/7/merge':
				if (!s.approvals.some((a) => a.state === 'APPROVED'))
					return r(405, { message: 'At least 1 approving review is required' });
				s.did.push(`${as} merges ${body.sha}`);
				s.prState = 'closed';
				return r(200, { sha: 'squashed' });
			case 'DELETE /git/refs/heads/projectmagic':
				s.commits = null;
				return r(204);
		}
		throw new Error(`no route for ${method} ${path}`);
	}
});

vi.mock('./db.ts', () => ({ db: () => sql }));
vi.mock('./github-app.ts', () => ({ installationClient: () => client('app') }));
vi.mock('./user-token.ts', () => ({
	userClient: () => client('person'),
	ReauthRequired: class extends Error {}
}));
vi.mock('./sync-runner.ts', () => ({ syncUntil: async () => true }));
vi.mock('@vercel/functions', () => ({ waitUntil: () => {} }));
vi.mock('$app/env/private', () => ({ INFERENCE_DAILY_TOKEN_LIMIT: 50000 }));

let id = '';
let user = '';
let other = '';

async function setUp(upTo = '999') {
	vi.resetModules();
	hub.s = fresh();
	await sql!.unsafe('drop schema if exists approve_test cascade; create schema approve_test');
	for (const f of readdirSync('migrations').sort())
		if (f <= upTo) await sql!.unsafe(readFileSync(`migrations/${f}`, 'utf8'));
	const people = await sql!`insert into app_user (github_id, github_login, refresh_token_enc)
		values (1, 'sam-lee', 'x'), (2, 'ana', 'x') returning id`;
	[user, other] = people.map((p) => String(p.id));
	const [t] =
		await sql!`insert into tenant (slug, name, status) values ('acme', 'Acme', 'active') returning id`;
	await sql!`insert into tenant_member (tenant_id, user_id, role, source)
		values (${t.id}, ${user}, 'admin', 'signup'), (${t.id}, ${other}, 'member', 'signup')`;
	await sql!`insert into installation (id, tenant_id, account_login) values (99, ${t.id}, 'acme')`;
	const cfg = sql!.json(
		JSON.parse(JSON.stringify(defaults({ name: 'web', defaultBranch: 'main' })))
	);
	const [p] =
		await sql!`insert into project (github_repo_id, owner, repo, installation_id, tenant_id, config_json)
		values (10, 'acme', 'web', 99, ${t.id}, ${cfg}) returning id`;
	id = String(p.id);
	await sql!`insert into ref (project_id, name, head_oid, committed_at, ahead, behind, active, pr_json)
		values (${id}, 'main', 'm', now(), 0, 0, true, '{}')`;
	await sql!`insert into ref_file (project_id, ref_name, path, oid) values (${id}, 'main', 'backlog.md', 'b')`;
	// Edits one at a time, not held for a batch.
	await sql!`insert into user_pref (user_id, batch_edits) values (${user}, false), (${other}, false)`;
}

const project = async () => (await (await import('./projects.ts')).projectById(id))!;
const edits = async () => (await import('./edits.ts')).edits;
const as = (u: string) => ({ id: u, githubLogin: 'x' }) as never;
const edit = async (item: string, u = user) =>
	(await edits()).edit(as(u), await project(), { op: 'remove', id: item }, null);
const turn = async (on: boolean) =>
	(await import('./approve-edits.ts')).setApprove(user, await project(), on);
const settle = async () =>
	(await import('./approve-edits.ts')).settleEdits(client('app') as never, await project());

describe.skipIf(!url)('edits where main needs a review (PM71)', () => {
	beforeEach(() => setUp());
	afterAll(async () => {
		await sql?.end();
	});

	it('is off until turned on: the edit waits, and nothing is approved', async () => {
		expect(await edit('AA1')).toMatchObject({ kind: 'pending' });
		expect(gh().did).toEqual([]);
		expect((await project()).edits).toMatchObject({ state: 'pending', pr: 7 });
	});

	it('turned on, the App approves the commit and the person merges it', async () => {
		expect(await turn(true)).toEqual({ ok: true });
		expect(await edit('AA1')).toMatchObject({ kind: 'merged', commit: 'squashed' });
		expect(gh().did).toEqual(['app approves c1', 'person merges c1']);
		expect((await project()).edits).toBeNull();
		const [r] = await sql!`select approving_pr from project`;
		expect(r.approving_pr).toBeNull();
	});

	it('takes edits already waiting with it, and its own merge of main', async () => {
		await edit('AA1');
		gh().mainMoved = true;
		await turn(true);
		expect(await edit('AA2')).toMatchObject({ kind: 'merged' });
		expect(gh().did).toEqual(['app approves c3', 'person merges c3']);
	});

	it('answers the Merge button too', async () => {
		await edit('AA1');
		const { mergeEdits } = await edits();
		expect(await mergeEdits(as(user), await project())).toMatchObject({ ok: false });
		await turn(true);
		expect(await mergeEdits(as(user), await project())).toEqual({
			ok: true,
			detail: 'Merged PR #7.'
		});
	});

	it('won’t approve when someone else pushed to the branch', async () => {
		await edit('AA1');
		await turn(true);
		gh().commits!.push('theirs1');
		expect(await edit('AA2')).toMatchObject({
			kind: 'pending',
			reason: expect.stringMatching(/commit theirs1 was not made by a person in Project Magic/)
		});
		expect(gh().did).toEqual([]);
	});

	it('won’t approve an acceptance no person made, even under a person’s edit', async () => {
		await edit('AA1');
		await turn(true);
		gh().commits!.push('auto1');
		await sql!`insert into edit_log (project_id, user_id, item_id, op, commit_oid, pr_number)
			values (${id}, null, 'AA2', 'accept', 'auto1', 7)`;
		expect(await edit('AA2')).toMatchObject({ kind: 'pending' });
		expect(gh().did).toEqual([]);
	});

	it('won’t approve while it holds an edit by someone who has since lost access', async () => {
		await sql!`insert into membership (user_id, project_id, role) values (${other}, ${id}, 'editor')`;
		await edit('AA1', other);
		await turn(true);
		await sql!`delete from membership`;
		const { mergeEdits } = await edits();
		expect(await mergeEdits(as(user), await project())).toMatchObject({
			ok: false,
			detail: expect.stringMatching(/can no longer edit/)
		});
		expect(await edit('AA2')).toMatchObject({ kind: 'pending' });
		// The same commit, carried over from a pull request closed without merging.
		await sql!`update edit_log set pr_number = 6`;
		expect(await mergeEdits(as(user), await project())).toMatchObject({ ok: false });
		await sql!`delete from app_user where id = ${other}`;
		expect(await mergeEdits(as(user), await project())).toMatchObject({ ok: false });
		expect(gh().did).toEqual([]);
	});

	it('won’t approve for a person who can’t edit the project here', async () => {
		await turn(true);
		expect(await edit('AA1', other)).toMatchObject({
			kind: 'pending',
			reason: expect.stringMatching(/can no longer edit/)
		});
		await sql!`insert into membership (user_id, project_id, role) values (${other}, ${id}, 'editor')`;
		expect(await edit('AA2', other)).toMatchObject({ kind: 'merged' });
	});

	it('is turned on only by an admin of the repository, recorded, and lapses with its team', async () => {
		const { approveSetting } = await import('./approve-edits.ts');
		gh().admin = false;
		expect(await turn(true)).toMatchObject({ ok: false });
		expect((await approveSetting(id)).on).toBe(false);
		gh().admin = true;
		await turn(true);
		expect(await approveSetting(id)).toMatchObject({ on: true, by: 'sam-lee' });
		const [t] =
			await sql!`insert into tenant (slug, name, status) values ('new', 'New', 'active') returning id`;
		const [was] = await sql!`select tenant_id from project`;
		await sql!`update project set tenant_id = ${t.id}`;
		expect((await approveSetting(id)).on).toBe(false);
		await sql!`update project set tenant_id = ${was.tenant_id}`;
		gh().admin = false;
		expect(await turn(false)).toEqual({ ok: true });
		expect((await approveSetting(id)).on).toBe(false);
		const log =
			await sql!`select data_json from audit_log where action = 'edits.approve' order by id`;
		expect(log.map((l) => l.data_json.on)).toEqual([true, false]);
	});

	it('a sync clears the notice only once the pull request is closed on GitHub', async () => {
		await edit('AA1');
		await settle();
		expect((await project()).edits).not.toBeNull();
		gh().prState = 'closed';
		await settle();
		expect((await project()).edits).toBeNull();
	});

	it('a sync withdraws an approval a dead request left, but not one still in use', async () => {
		gh().approvals = [{ id: 1, state: 'APPROVED', body: APPROVAL_BODY, user: { type: 'Bot' } }];
		await sql!`update project set approving_pr = 7, approving_at = now()`;
		await settle();
		expect(gh().approvals[0].state).toBe('APPROVED');
		await sql!`update project set approving_at = now() - interval '3 minutes'`;
		await settle();
		expect(gh().approvals[0].state).toBe('DISMISSED');
		const [r] = await sql!`select approving_pr from project`;
		expect(r.approving_pr).toBeNull();
	});

	it('before migration 018, edits and syncs work as they did', async () => {
		await setUp('017_z');
		const { approveSetting } = await import('./approve-edits.ts');
		expect(await approveSetting(id)).toMatchObject({ on: false, available: false });
		expect(await turn(true)).toMatchObject({ ok: false });
		expect(await edit('AA1')).toMatchObject({ kind: 'pending' });
		gh().prState = 'closed';
		await settle();
		expect((await project()).edits).toBeNull();
	});
});
