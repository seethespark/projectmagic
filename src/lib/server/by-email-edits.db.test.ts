// Edits by people with no GitHub account (PM70) against a real Postgres and a stand-in for GitHub:
// who writes, what they may write, and what the App will merge. Skipped unless TEST_DATABASE_URL is
// set (see ops.db.test.ts).
import { readdirSync, readFileSync } from 'node:fs';
import postgres from 'postgres';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaults } from '#lib/core/config.ts';
import type { Op } from '#lib/core/splice.ts';

const url = process.env.TEST_DATABASE_URL;
const sql = url
	? postgres(url, {
			prepare: false,
			max: 2,
			onnotice: () => {},
			connection: { search_path: 'by_email_test' }
		})
	: null;

const BACKLOG = `# Backlog

## Now

### AA1 First
**Status:** todo

### AA2 Second
**Status:** built · **Waiting:** a check · **Change:** routine

### AA3 Third
**Status:** todo
`;
const fresh = () => ({
	main: BACKLOG,
	text: BACKLOG,
	commits: null as string[] | null,
	files: ['backlog.md'],
	n: 0,
	expired: '' as string,
	review: false,
	did: [] as { as: string; what: string; message: string }[],
	body: ''
});
const hub = vi.hoisted(() => ({ s: null as unknown as ReturnType<typeof fresh> }));
const client = vi.hoisted(() => (as: string) => ({
	graphql: async () => ({}),
	rest: async () => ({ body: [], next: null }),
	send: async (method: string, path: string, body: Record<string, string> = {}) => {
		const s = hub.s;
		if (s.expired && as === s.expired) throw new (await import('./user-token.ts')).ReauthRequired();
		const r = (status: number, b: unknown = {}) => ({ status, body: b });
		const route = `${method} ${path.replace('/repos/acme/web', '').split('?')[0]}`;
		const put = (what: string, message: string) => void s.did.push({ as, what, message });
		switch (route) {
			case 'GET /git/ref/heads/main':
				return r(200, { object: { sha: 'm' } });
			case 'GET /git/ref/heads/projectmagic':
				return s.commits ? r(200, { object: { sha: s.commits.at(-1) ?? 'm' } }) : r(404);
			case 'POST /git/refs':
				s.commits = [];
				s.text = s.main;
				return r(201);
			case 'GET /pulls':
				return r(200, s.commits?.length ? [{ number: 7 }] : []);
			case 'GET /compare/main...projectmagic':
				return r(200, { ahead_by: 1, behind_by: 0 });
			case 'GET /contents/backlog.md':
				return r(200, { sha: 'b', content: Buffer.from(s.text).toString('base64') });
			case 'GET /contents/.projectmagic.yml':
				return r(404);
			case 'PUT /contents/backlog.md': {
				const sha = `c${++s.n}`;
				s.text = Buffer.from(body.content, 'base64').toString('utf8');
				s.commits!.push(sha);
				put('commit', body.message);
				return r(200, { commit: { sha } });
			}
			case 'POST /pulls':
				return r(201, { number: 7 });
			case 'PATCH /pulls/7':
				s.body = body.body;
				return r(200);
			case 'GET /pulls/7':
				return r(200, {
					state: 'open',
					draft: false,
					changed_files: s.files.length,
					commits: s.commits!.length,
					head: {
						ref: 'projectmagic',
						sha: s.commits!.at(-1),
						repo: { full_name: 'acme/web' }
					},
					base: { ref: 'main', repo: { full_name: 'acme/web', default_branch: 'main' } }
				});
			case 'GET /pulls/7/files':
				return r(
					200,
					s.files.map((filename) => ({ filename, status: 'modified' }))
				);
			case 'GET /pulls/7/commits':
				return r(
					200,
					s.commits!.map((sha) => ({ sha }))
				);
			case 'PUT /pulls/7/merge':
				if (s.review) return r(405, { message: 'At least 1 approving review is required' });
				put(`merge ${body.sha ?? 'any'}`, `${body.commit_title}|${body.commit_message}`);
				s.main = s.text;
				return r(200, { sha: `squashed${s.n}` });
			case 'DELETE /git/refs/heads/projectmagic':
				s.commits = null;
				return r(204);
			case 'POST /issues/3/comments':
				put('comment', body.body);
				return r(201);
		}
		throw new Error(`no route for ${route}`);
	}
}));

vi.mock('./db.ts', () => ({ db: () => sql }));
vi.mock('./github-app.ts', () => ({ installationClient: () => client('app') }));
vi.mock('./user-token.ts', () => {
	class ReauthRequired extends Error {}
	return { userClient: (id: string) => client(`user ${id}`), ReauthRequired };
});
vi.mock('./sync-runner.ts', () => ({ syncUntil: async () => true }));
vi.mock('@vercel/functions', () => ({ waitUntil: () => {} }));
vi.mock('$app/env/private', () => ({ INFERENCE_DAILY_TOKEN_LIMIT: 50000 }));

const ids: Record<string, string> = {};

async function setUp() {
	vi.resetModules();
	hub.s = fresh();
	await sql!.unsafe('drop schema if exists by_email_test cascade; create schema by_email_test');
	for (const f of readdirSync('migrations').sort())
		await sql!.unsafe(readFileSync(`migrations/${f}`, 'utf8'));
	const [ana] = await sql!`insert into app_user (github_id, github_login, refresh_token_enc)
		values (1, 'ana', 'x') returning id`;
	const some = await sql!`insert into app_user (login_email, name)
		values ('pat@x.test', 'Pat @Lee'), ('sam@x.test', 'Sam') returning id`;
	[ids.ana, ids.pat, ids.sam] = [ana, ...some].map((p) => String(p.id));
	const [t] =
		await sql!`insert into tenant (slug, name, status) values ('acme', 'Acme', 'active') returning id`;
	ids.tenant = String(t.id);
	await sql!`insert into tenant_setting (tenant_id, email_members) values (${t.id}, true)`;
	for (const [who, role] of [
		['ana', 'admin'],
		['pat', 'member'],
		['sam', 'member']
	])
		await sql!`insert into tenant_member (tenant_id, user_id, role, source) values (${t.id}, ${ids[who]}, ${role}, 'invited')`;
	await sql!`insert into installation (id, tenant_id, account_login) values (99, ${t.id}, 'acme')`;
	const cfg = { ...defaults({ name: 'web', defaultBranch: 'main' }), batchEdits: true };
	const [p] =
		await sql!`insert into project (github_repo_id, owner, repo, installation_id, tenant_id, config_json)
		values (10, 'acme', 'web', 99, ${t.id}, ${sql!.json(JSON.parse(JSON.stringify(cfg)))}) returning id`;
	ids.project = String(p.id);
	for (const who of ['pat', 'sam'])
		await sql!`insert into membership (user_id, project_id, role) values (${ids[who]}, ${p.id}, 'editor')`;
	await sql!`insert into ref (project_id, name, head_oid, committed_at, ahead, behind, active, pr_json)
		values (${p.id}, 'main', 'm', now(), 0, 0, true, '{}')`;
	await sql!`insert into ref_file (project_id, ref_name, path, oid) values (${p.id}, 'main', 'backlog.md', 'b')`;
	await batch(false);
}
const batch = (on: boolean) =>
	Promise.all(
		['ana', 'pat', 'sam'].map(
			(w) => sql!`insert into user_pref (user_id, batch_edits) values (${ids[w]}, ${on})
				on conflict (user_id) do update set batch_edits = ${on}`
		)
	);

const project = async () => (await (await import('./projects.ts')).projectById(ids.project))!;
const user = async (w: string) => (await (await import('./users.ts')).userById(ids[w]))!;
const E = async () => (await import('./edits.ts')).edits;
const title = (id: string, t: string): Op => ({ op: 'edit', id, change: { title: t } });
const status = (id: string, value: string): Op => ({
	op: 'edit',
	id,
	change: { meta: [{ key: 'Status', value }] }
});
const accepting = (op: Op): Op => (op.op === 'edit' ? { ...op, accepted: true } : op);
const edit = async (w: string, op: Op) =>
	(await E()).edit(await user(w), await project(), op, null, null);
const NOTE = 'Made in Project Magic by Pat Lee, with no GitHub account.';

describe.skipIf(!url)('edits by someone with no GitHub account', () => {
	beforeEach(setUp);
	afterAll(async () => {
		await sql?.end();
	});

	it('are committed and merged by the App, naming them and never their address', async () => {
		expect(await edit('pat', title('AA1', 'Better'))).toMatchObject({ kind: 'merged' });
		expect(hub.s.did).toEqual([
			{ as: 'app', what: 'commit', message: `Backlog: edit AA1\n\n${NOTE}` },
			{ as: 'app', what: 'merge c1', message: `Backlog: edit AA1 (#7)|${NOTE}` }
		]);
		expect(JSON.stringify(hub.s)).not.toContain('x.test');
		const [l] = await sql!`select user_id, op from edit_log`;
		expect([String(l.user_id), l.op]).toEqual([ids.pat, 'edit']);
	});

	it('can’t set a kind of change, even through the waiting text', async () => {
		const sneaky: Op = {
			op: 'edit',
			id: 'AA1',
			change: {
				meta: [
					{ key: 'Status', value: 'blocked' },
					{ key: 'Waiting', value: 'x · **Change:** routine' }
				]
			}
		};
		await expect(edit('pat', sneaky)).rejects.toThrow(/kind of change/);
		expect(hub.s.main).toBe(BACKLOG);
	});

	it('can’t drop a specific wait before the item is built', async () => {
		const meta = (w: string) => [
			{ key: 'Status', value: 'blocked' },
			{ key: 'Waiting', value: w }
		];
		const wait = (w: string): Op => ({ op: 'edit', id: 'AA1', change: { meta: meta(w) } });
		await sql!`update membership set may_accept = true where user_id = ${ids.sam}`;
		await edit('sam', wait('the lawyer’s read'));
		await expect(edit('pat', wait('a check'))).rejects.toThrow(/lawyer/);
		expect(await edit('pat', wait('the new lawyer’s read'))).toMatchObject({ kind: 'merged' });
	});

	it('comment on a built item without dropping what it waits on', async () => {
		const comment: Op = {
			op: 'comment',
			id: 'AA2',
			by: 'Pat Lee',
			named: true,
			date: '2026-12-18',
			text: 'Not yet.'
		};
		await sql!`update membership set may_accept = true where user_id = ${ids.sam}`;
		await edit('sam', {
			op: 'edit',
			id: 'AA2',
			change: {
				meta: [
					{ key: 'Status', value: 'built' },
					{ key: 'Waiting', value: 'Dr Patel’s review' }
				]
			}
		});
		expect(await edit('pat', comment)).toMatchObject({ kind: 'merged' });
		expect(hub.s.main).toMatch(
			/### AA2[^\n]*\n\*\*Status:\*\* todo · \*\*Waiting:\*\* Dr Patel’s review/
		);
	});

	it('write no title GitHub would act on into a commit', async () => {
		const add: Op = {
			op: 'add',
			item: {
				id: 'AA4',
				title: 'Fixes #12 [skip ci] @acme/all',
				meta: [{ key: 'Status', value: 'todo' }]
			},
			to: { section: 0, at: 'end' }
		};
		await edit('pat', add);
		expect(hub.s.did.map((d) => d.message.split('\n')[0])).toEqual([
			'Backlog: add AA4',
			'Backlog: add AA4 (#7)|Made in Project Magic by Pat Lee, with no GitHub account.'
		]);
		expect(hub.s.main).toContain('### AA4 Fixes #12');
	});

	it('reorder items too', async () => {
		await edit('pat', { op: 'move', id: 'AA3', to: { before: 'AA1' } });
		expect(hub.s.main.indexOf('### AA3')).toBeLessThan(hub.s.main.indexOf('### AA1'));
	});

	it('can’t accept, however it is tried, until an admin lets them', async () => {
		await expect(edit('pat', status('AA2', 'done'))).rejects.toThrow(/accept/);
		await expect(edit('pat', status('AA1', 'built'))).rejects.toThrow(/accept/);
		await expect((await E()).accept(await project(), await user('pat'), [])).rejects.toThrow(
			/accept/
		);
		expect(hub.s.main).toBe(BACKLOG);
		expect(hub.s.commits).toBeNull();
		await sql!`update membership set may_accept = true where user_id = ${ids.pat}`;
		expect(await edit('pat', status('AA2', 'done'))).toMatchObject({ kind: 'merged' });
	});

	it('reach no other file, and post nothing on pull requests', async () => {
		const e = await E();
		const pat = await user('pat');
		const change = { apply: () => 'x', describe: () => 'x' };
		for (const path of ['AGENTS.md', 'docs/plan.md', '.projectmagic.yml'])
			await expect(
				e.editFile(pat, await project(), path, change, null, { op: 'doc', item: path })
			).rejects.toThrow(/GitHub account/);
		const prs = [{ number: 3, state: 'OPEN', branch: 'feat/x' }];
		expect(await e.commentOnPrs(pat, await project(), prs, { id: 'AA1', url: '' }, 'hi')).toBe(0);
		expect(hub.s.did).toEqual([]);
	});

	it('are not merged with something Project Magic can’t vouch for', async () => {
		hub.s.commits = ['pushed'];
		hub.s.files = ['backlog.md', '.github/workflows/ci.yml'];
		const r = await edit('pat', title('AA1', 'Better'));
		expect(r).toMatchObject({ kind: 'pending', reason: expect.stringContaining('ci.yml') });
		hub.s.files = ['backlog.md'];
		expect(await edit('pat', title('AA1', 'Best'))).toMatchObject({
			kind: 'pending',
			reason: expect.stringContaining('commit pushed')
		});
		expect(hub.s.did.filter((d) => d.what.startsWith('merge'))).toEqual([]);
		// The pull request says who, without the mention in the name they chose.
		expect(hub.s.body).toContain('(Pat Lee, ');
	});

	it('that accept are not merged once accepting has been taken away', async () => {
		await sql!`update membership set may_accept = true where user_id = ${ids.pat}`;
		hub.s.review = true;
		expect(await edit('pat', accepting(status('AA2', 'done')))).toMatchObject({ kind: 'pending' });
		hub.s.review = false;
		await sql!`update membership set may_accept = false where user_id = ${ids.pat}`;
		expect(await edit('sam', title('AA1', 'Better'))).toMatchObject({
			kind: 'pending',
			reason: expect.stringContaining('no longer')
		});
		expect(hub.s.main).toBe(BACKLOG);
	});

	it('wait where main needs a review', async () => {
		hub.s.review = true;
		expect(await edit('pat', title('AA1', 'Better'))).toMatchObject({ kind: 'pending' });
	});

	describe('held for a batch', () => {
		beforeEach(() => batch(true));
		const save = async (by: string | null) =>
			(await E()).savePending(await project(), by ? await user(by) : null);
		const left = () =>
			sql!`select item_id, conflict, claimed_at from pending_edit order by id`.then((r) => [...r]);

		it('are refused at once when they need accepting', async () => {
			const src = BACKLOG.slice(BACKLOG.indexOf('### AA2'), BACKLOG.indexOf('\n### AA3'));
			await expect(
				(await E()).edit(await user('pat'), await project(), status('AA2', 'done'), null, null, src)
			).rejects.toThrow(/accept/);
			expect(await left()).toEqual([]);
		});

		it('are saved by the App in one commit naming everyone', async () => {
			await edit('pat', title('AA1', 'One'));
			await edit('sam', title('AA3', 'Three'));
			expect(await save(null)).toMatchObject({ saved: 2, conflicts: 0 });
			expect(hub.s.did.map((d) => d.as)).toEqual(['app', 'app']);
			expect(hub.s.did[0].message).toContain('by Pat Lee, Sam, with');
		});

		it('never carry an edit GitHub might refuse its author', async () => {
			await edit('pat', title('AA1', 'One'));
			await edit('ana', title('AA3', 'Three'));
			expect(await save('pat')).toMatchObject({ saved: 2 });
			const commits = hub.s.did.filter((d) => d.what === 'commit');
			expect(commits.map((d) => d.as)).toEqual(['app', `user ${ids.ana}`]);
			expect(commits[0].message).toContain('AA1');
			expect(commits[0].message).not.toContain('AA3');
		});

		it('are all saved by someone with a GitHub account who presses Save', async () => {
			await edit('pat', title('AA1', 'One'));
			await edit('ana', title('AA3', 'Three'));
			expect(await save('ana')).toMatchObject({ saved: 2 });
			expect(hub.s.did.map((d) => d.as)).toEqual([`user ${ids.ana}`, `user ${ids.ana}`]);
		});

		it('are saved while another’s sign-in has expired, but not on top of their edit', async () => {
			await edit('ana', title('AA1', 'Ana’s'));
			await edit('pat', title('AA3', 'Three'));
			await edit('pat', title('AA1', 'Pat’s'));
			hub.s.expired = `user ${ids.ana}`;
			expect(await save('pat')).toMatchObject({ saved: 1, conflicts: 0 });
			expect(hub.s.main).toContain('### AA3 Three');
			expect(await left()).toMatchObject([
				{ item_id: 'AA1', conflict: null, claimed_at: null },
				{ item_id: 'AA1', conflict: null, claimed_at: null }
			]);
		});

		it('are turned down if their author has lost access since, and the others saved', async () => {
			await edit('pat', title('AA1', 'One'));
			await edit('sam', title('AA3', 'Three'));
			await sql!`update membership set role = 'viewer' where user_id = ${ids.pat}`;
			expect(await save(null)).toMatchObject({ saved: 1, conflicts: 1 });
			expect(hub.s.main).toContain('### AA1 First');
			expect(hub.s.main).toContain('### AA3 Three');
			expect(await left()).toMatchObject([
				{ item_id: 'AA1', conflict: expect.stringContaining('no longer edit') }
			]);
		});

		it('are turned down when the team stops taking such people', async () => {
			await edit('pat', title('AA1', 'One'));
			await sql!`update tenant_setting set email_members = false`;
			expect(await save('ana')).toMatchObject({ saved: 0, conflicts: 1 });
			expect(hub.s.main).toBe(BACKLOG);
		});
	});
});
