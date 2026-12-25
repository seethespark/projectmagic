import { sayCode } from '#lib/text.ts';
import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { GitHubClient } from './github-client.ts';
import { freshSchema, testSql } from './test-database.ts';

const { GitHubError } = await import('./github-client.ts');
const sql = testSql('task_sync', 4);
vi.mock('./db.ts', () => ({ db: () => sql }));
// Writes go to the fake below, and the test syncs for itself.
let writer: GitHubClient['send'] = async () => {
	throw new Error('nothing is written');
};
vi.mock('./user-token.ts', async (actual) => ({
	...(await actual<typeof import('./user-token.ts')>()),
	userClient: () => ({ send: (...a: Parameters<GitHubClient['send']>) => writer(...a) })
}));
let reading = true;
vi.mock('./plans.ts', async (actual) => {
	const real = await actual<typeof import('./plans.ts')>();
	return {
		...real,
		planOf: async (id: string) => {
			const plan = await real.planOf(id);
			return { ...plan, flags: { ...plan.flags, backlog_md: reading } };
		}
	};
});
vi.mock('./github-app.ts', async (actual) => ({
	...(await actual<typeof import('./github-app.ts')>()),
	installationClient: () => ({
		...gh,
		send: (...a: Parameters<GitHubClient['send']>) => writer(...a)
	})
}));
const asked = vi.fn();
vi.mock('./sync-runner.ts', async (actual) => ({
	...(await actual<typeof import('./sync-runner.ts')>()),
	syncUntil: async () => true,
	syncInBackground: asked
}));

const { syncProject } = await import('./sync.ts');
const { agentSection } = await import('#lib/core/scaffold.ts');
const { listView } = await import('./project-views.ts');
const { syncTasks } = await import('./task-sync.ts');
const { PARSER_VERSION } = await import('./sync.ts');
const { loadProjectState } = await import('./project-state.ts');
const { edit } = await import('./edits.ts');
const { raisable, raiseFromSlack } = await import('./slack-raise.ts');
const { userById } = await import('./users.ts');
const { tenantsOf } = await import('./tenants.ts');
const { allProjects } = await import('./projects.ts');
const { formatId } = await import('#lib/core/ids.ts');
const layout = await import('../../routes/p/[repo]/+layout.server.ts');
const epicsPage = await import('../../routes/p/[repo]/epics/+page.server.ts');
const newPage = await import('../../routes/p/[repo]/new/+page.server.ts');
const editPage = await import('../../routes/p/[repo]/i/[id]/edit/+page.server.ts');
const acceptPage = await import('../../routes/p/[repo]/accept/+page.server.ts');

const task = (id: string, status: string, extra = '') =>
	`---\nid: ${id}\ntitle: Task ${id}\nstatus: ${status}\n${extra}---\n\nText of ${id}.\n`;

/** A repository as GitHub would answer for it: files by path, at one head. */
let head = 'c1';
let files: Record<string, string> = {};
/** Git's own blob id, remembered so a blob can be asked for by it. */
const blobs = new Map<string, string>();
const oid = (text: string) => {
	const id = createHash('sha1')
		.update(`blob ${Buffer.byteLength(text)}\0${text}`)
		.digest('hex');
	blobs.set(id, text);
	return id;
};
/** Branches besides main, each with its own files. */
let others: Record<string, { head: string; files: Record<string, string> }> = {};
const filesAt = (rev: string) => Object.values(others).find((o) => o.head === rev)?.files ?? files;

function object(expression: string) {
	if (!expression.includes(':')) {
		if (blobs.has(expression)) return { text: blobs.get(expression)! };
		return { associatedPullRequests: { nodes: [{ number: 7 }] } };
	}
	const path = expression.slice(expression.indexOf(':') + 1);
	const at = filesAt(expression.slice(0, expression.indexOf(':')));
	const inside = (dir: string) => Object.entries(at).filter(([f]) => f.startsWith(`${dir}/`));
	if (at[path] !== undefined) return { text: at[path] };
	const tree = (dir: string): unknown[] => {
		const names = new Set(inside(dir).map(([f]) => f.slice(dir.length + 1).split('/')[0]));
		return [...names].map((name) => {
			const full = `${dir}/${name}`;
			// A tree's id changes with anything under it, as git's does.
			return at[full] !== undefined
				? { name, type: 'blob', oid: oid(at[full]) }
				: {
						name,
						type: 'tree',
						oid: `t${oid(JSON.stringify(inside(full)))}`,
						object: { entries: tree(full) }
					};
		});
	};
	const entries = tree(path);
	return entries.length ? { entries } : null;
}

const gh: GitHubClient = {
	async graphql<T>(query: string) {
		if (query.includes('refPrefix')) {
			const paths = [...query.matchAll(/f(\d+): file\(path: "([^"]*)"\)/g)];
			return {
				repository: {
					defaultBranchRef: { name: 'main' },
					refs: {
						pageInfo: { hasNextPage: false, endCursor: null },
						nodes: [
							{ name: 'main', head, files, ahead: 0 },
							...Object.entries(others).map(([name, o]) => ({ name, ...o, ahead: 1 }))
						].map((b) => ({
							name: b.name,
							compare: { aheadBy: 0, behindBy: b.ahead },
							target: {
								oid: b.head,
								committedDate: new Date().toISOString(),
								messageHeadline: 'x',
								...Object.fromEntries(
									paths.map(([, i, p]) => [
										`f${i}`,
										b.files[p] === undefined ? null : { oid: oid(b.files[p]) }
									])
								)
							},
							associatedPullRequests: { nodes: [] }
						}))
					}
				}
			} as T;
		}
		const found = [...query.matchAll(/(\w+): object\((?:expression|oid): ("(?:[^"\\]|\\.)*")\)/g)];
		return {
			repository: Object.fromEntries(found.map(([, a, e]) => [a, object(JSON.parse(e) as string)]))
		} as T;
	},
	async rest<T>(path: string) {
		const compared = path.match(/\/compare\/[^.]+\.\.\.([^?]+)/);
		if (compared) {
			const theirs = filesAt(decodeURIComponent(compared[1]));
			const changed = Object.entries(theirs)
				.filter(([f, text]) => files[f] !== text)
				.map(([filename, text]) => ({ filename, status: 'modified', sha: oid(text) }));
			return { body: { files: changed } as T, next: null };
		}
		return {
			body: (path.includes('&path=')
				? [{ sha: head, commit: { committer: { date: '2026-10-02T12:00:00Z' } } }]
				: []) as T,
			next: null
		};
	},
	async send(...a) {
		return writer(...a);
	}
};

describe.skipIf(!sql)('a Backlog.md task folder', () => {
	let project: string;
	beforeAll(async () => {
		await freshSchema('task_sync', sql!);
		const [t] = await sql!`
			insert into tenant (slug, name, status) values ('acme', 'Acme', 'active') returning tenant_id`;
		const [i] = await sql!`
			insert into installation (github_installation_id, tenant_id, github_account_login)
			values (1, ${t.tenant_id}, 'acme') returning installation_id`;
		[{ project_id: project }] = await sql!`
			insert into project (github_repo_id, owner, repo, tenant_id, installation_id)
			values (1, 'acme', 'r', ${t.tenant_id}, ${i.installation_id}) returning project_id`;
	});
	afterAll(() => sql!.end());

	const sync = (taskFolders = true) =>
		syncProject(gh, sql!, { id: project, owner: 'acme', repo: 'r', config: null, taskFolders });
	/** What a page load is given for someone who may edit the project. */
	let user: string;
	const event = async (params: Record<string, string> = {}) => {
		const [tenant] = await tenantsOf(user);
		const [here] = await allProjects(tenant.id);
		return {
			locals: {
				user: await userById(user),
				tenant,
				memberships: [],
				project: here,
				states: new Map()
			},
			params: { repo: here.param, ...params },
			url: new URL('https://x.test/p/r')
		} as never;
	};
	const state = async () => {
		await sql!`update project set last_sync_at = clock_timestamp() where project_id = ${project}`;
		return loadProjectState(project);
	};

	it('is not read where the plan lacks it', async () => {
		files = { 'backlog/tasks/t-1 - a.md': task('T-1', 'To Do') };
		await sync(false);
		expect((await state()).items).toEqual([]);
	});

	it('shows its tasks, read-only, with dates from the files', async () => {
		files = {
			'backlog.md': '# Backlog\n',
			'backlog/tasks/t-1 - a.md': task('T-1', 'To Do'),
			'backlog/tasks/t-2 - b.md': task('T-2', 'In Progress', 'dependencies: [T-1]\n'),
			'backlog/completed/t-3 - c.md': task('T-3', 'Done', "updated_date: '2026-05-01'\n"),
			'backlog/completed/t-4 - d.md': task('T-4', 'Done', "completed_date: '2026-06-01'\n")
		};
		await sync();
		const s = await state();
		expect(s.readOnly).toBe(true);
		expect(s.items.map((i) => [i.id, i.status]).sort()).toEqual([
			['T-1', 'todo'],
			['T-2', 'in progress'],
			['T-3', 'done'],
			['T-4', 'done']
		]);
		expect(s.done.map((d) => [d.id, d.at, d.aboutAt, d.pr])).toEqual([
			['T-4', '2026-06-01T00:00:00.000Z', undefined, null],
			['T-3', null, '2026-05-01T00:00:00.000Z', null]
		]);
	});

	it('dates a task from the commit once a sync has seen it open', async () => {
		head = 'c2';
		delete files['backlog/tasks/t-1 - a.md'];
		files['backlog/completed/t-1 - a.md'] = task('T-1', 'Done');
		// Moved, and it was done already: that is tidying, not finishing.
		files['backlog/tasks/t-5 - e.md'] = task('T-5', 'To Do');
		await sync();
		const done = (await state()).done;
		expect(done[0]).toMatchObject({
			id: 'T-1',
			at: '2026-10-02T12:00:00.000Z',
			pr: 7,
			commit: 'c2'
		});
		expect(done.find((d) => d.id === 'T-3')).toMatchObject({ at: null, pr: null });
	});

	it('refuses an edit', async () => {
		const row = { id: project, owner: 'acme', repo: 'r' } as never;
		await expect(
			edit({ id: 'x' } as never, row, { op: 'remove', id: 'T-2' }, null)
		).rejects.toThrow(/Backlog\.md task/);
	});

	it('says which files it could not read', async () => {
		head = 'c3';
		files['backlog/tasks/broken.md'] = 'no front matter';
		await sync();
		expect((await state()).health.warnings.map((w) => w.message)).toEqual([
			expect.stringContaining('backlog/tasks/broken.md')
		]);
	});

	it('leaves the text of done tasks to their own pages', async () => {
		const rows = listView(await state(), {}).top.flatMap((e) =>
			e.kind === 'item' ? [e.item] : []
		);
		const by = new Map(rows.map((r) => [r.id, r]));
		expect(by.get('T-3')).toMatchObject({ bodyHtml: null, textElsewhere: true });
		expect(by.get('T-2')!.bodyHtml).toContain('Text of T-2');
	});

	it('knows a task again after the prefix changes', async () => {
		const stored = () =>
			sql!`select item_id, finished_at, is_approximate, commit_oid from cache.task_finished
				where project_id = ${project} order by item_id`;
		const before = await stored();
		head = 'c3b';
		delete files['backlog/tasks/broken.md'];
		files = Object.fromEntries(
			Object.entries(files).map(([path, text]) => [
				path.replace('/t-', '/back-'),
				text.replaceAll('T-', 'BACK-')
			])
		);
		await sync();
		expect(await stored()).toEqual(
			before.map((r) => ({ ...r, item_id: r.item_id.replace('T-', 'BACK-') }))
		);
	});

	it('keeps one stored copy of the folder', async () => {
		expect(await sql!`select 1 from cache.blob_parse where oid like 'tasks:%'`).toHaveLength(1);
	});

	it('parses what it fetched, however long the fetching took', async () => {
		await sql!`delete from cache.blob_text`;
		let ticks = 0;
		// The time runs out as the files arrive.
		const read = await syncTasks(gh, sql!, { id: project, owner: 'acme', repo: 'r' }, head, 1, {
			readMs: 15,
			clock: () => ++ticks * 10
		});
		const [{ n }] = await sql!`select jsonb_array_length(parsed_json->'items') as n
			from cache.blob_parse where oid = ${read!.oid}`;
		expect(n).toBeGreaterThan(0);
		await sql!`delete from cache.blob_parse where oid = ${read!.oid}
			and not exists (select 1 from cache.branch_file f where f.oid = ${read!.oid})`;
	});

	it('offers adding, raising and editing, and no accepting', async () => {
		const [u] = await sql!`
			insert into account (github_id, github_login, refresh_token_enc)
			values (1, 'ana', 'x') returning account_id as id`;
		user = String(u.id);
		await sql!`insert into tenant_membership (tenant_id, account_id, role, source)
			select tenant_id, ${user}, 'admin', 'signup' from project`;
		await sql!`insert into slack_installation (tenant_id, slack_team_id, slack_team_name, bot_token_enc, origin)
			select tenant_id, 'T0', 'Acme', 'x', 'https://x.test' from project`;
		await state();
		expect(await raisable(user, 'T0')).toHaveLength(1);
		const shell = (await layout.load(await event())) as { project: Record<string, unknown> };
		expect(shell.project).toMatchObject({
			readOnly: true,
			canEdit: false,
			canAddTasks: true,
			canAccept: false,
			taskFolderIgnored: false
		});
		expect(await epicsPage.load(await event())).toMatchObject({ addTo: [] });
		const refused = { status: 403, body: { code: 'item.read_only' } };
		expect(await newPage.load(await event())).toEqual({ task: true });
		// A task's own form is offered (§6); a finished task's file isn't changed.
		expect(await editPage.load(await event({ id: 'BACK-2' }))).toMatchObject({
			task: { values: { status: 'In Progress' }, statuses: ['To Do', 'In Progress', 'Done'] }
		});
		await expect(editPage.load(await event({ id: 'BACK-3' }))).rejects.toMatchObject(refused);
		await expect(acceptPage.load(await event())).rejects.toMatchObject(refused);
	});

	/** GitHub's side of the write path, for one edit merged at once. */
	function writing() {
		const puts: { path: string; text: string; sha: string; message: string }[] = [];
		writer = (async (method: string, path: string, body?: Record<string, string>) => {
			const at = path.match(/\/contents\/([^?]+)/)?.[1];
			const blob = path.match(/\/git\/blobs\/(\w+)$/)?.[1];
			if (blob) {
				const text = blobs.get(blob);
				return text === undefined
					? { status: 404, body: {} }
					: { status: 200, body: { content: Buffer.from(text).toString('base64') } };
			}
			if (method === 'GET' && at) {
				const file = decodeURIComponent(at);
				const text = files[file];
				return text === undefined
					? { status: 404, body: {} }
					: {
							status: 200,
							body: { sha: oid(text), content: Buffer.from(text).toString('base64') }
						};
			}
			if (method === 'PUT' && at) {
				const text = Buffer.from(body!.content, 'base64').toString();
				puts.push({ path: decodeURIComponent(at), text, sha: body!.sha, message: body!.message });
				return { status: 200, body: { commit: { sha: 'e1' } } };
			}
			if (path.endsWith('/git/ref/heads/main'))
				return { status: 200, body: { object: { sha: head } } };
			if (path.endsWith('/git/ref/heads/projectmagic')) return { status: 404, body: {} };
			if (method === 'GET' && path.includes('/pulls?')) return { status: 200, body: [] };
			if (path.endsWith('/merge')) return { status: 200, body: { sha: 'm1' } };
			return { status: method === 'DELETE' ? 204 : 201, body: { number: 9 } };
		}) as GitHubClient['send'];
		return puts;
	}
	const post = async (id: string, fields: Record<string, string>) => {
		const given = (await event({ id })) as unknown as Record<string, unknown>;
		const body = new FormData();
		for (const [k, v] of Object.entries(fields)) body.set(k, v);
		return { ...given, request: new Request('https://x.test', { method: 'POST', body }) } as never;
	};
	const ran = async (run: () => unknown) => {
		try {
			return await run();
		} catch (e) {
			return e; // a redirect
		}
	};
	const saved = (id: string) => ({ status: 303, location: expect.stringContaining(`/i/${id}`) });
	const opened = async (id: string) =>
		(
			(await editPage.load(await event({ id }))) as {
				task: { values: Record<string, string>; base: string };
			}
		).task;
	const path = 'backlog/tasks/back-2 - b.md';

	it('saves a task’s form to its file alone, writing only what changed', async () => {
		const puts = writing();
		const { values, base } = await opened('BACK-2');
		const done = await ran(async () =>
			editPage.actions.save(
				await post('BACK-2', { ...values, was: JSON.stringify(values), base, title: 'Renamed' })
			)
		);
		expect(done).toMatchObject(saved('BACK-2'));
		expect(puts).toHaveLength(1);
		expect(puts[0]).toMatchObject({ path, sha: base, message: 'Backlog: edit BACK-2' });
		expect(puts[0].text).toContain('title: Renamed\nstatus: In Progress\n');
	});

	it('shows what changed underneath, and writes nothing', async () => {
		const puts = writing();
		const { values, base } = await opened('BACK-2');
		const folder = files;
		files = { ...files, [path]: files[path].replace('status: In Progress', 'status: Blocked') };
		const failed = await editPage.actions.save(
			await post('BACK-2', { ...values, was: JSON.stringify(values), base, title: 'Mine' })
		);
		expect(failed).toMatchObject({ status: 409, data: { taskForm: { base: oid(files[path]) } } });
		const { conflict } = (failed as unknown as { data: { conflict: Record<string, unknown[]> } })
			.data;
		expect(conflict.mine).toContainEqual({ kind: 'add', text: 'title: Mine' });
		expect(conflict.theirs).toContainEqual({ kind: 'add', text: 'status: Blocked' });
		expect(puts).toEqual([]);
		files = folder;
	});

	it('writes a Board column as the team’s status', async () => {
		const puts = writing();
		await ran(async () => editPage.actions.status(await post('BACK-2', { status: 'todo' })));
		expect(puts[0].text).toContain('status: To Do\n');
		expect(puts[0].text).toContain('workflow_history:');
		expect(await editPage.actions.status(await post('BACK-2', { status: 'built' }))).toMatchObject({
			status: 400
		});
		expect(puts).toHaveLength(1);
	});

	it('adds a comment to the task’s file', async () => {
		const puts = writing();
		await ran(async () => editPage.actions.comment(await post('BACK-2', { text: 'Look again' })));
		expect(puts[0].message).toBe('Backlog: comment BACK-2');
		expect(puts[0].text).toMatch(/author: ana\ncreated: [0-9TZ:-]+\n\n---\n\nLook again\n\n---/);
	});

	it('never shows a cached file that isn’t in this repository', async () => {
		writing();
		const theirs = 'a'.repeat(40);
		await sql!`insert into cache.blob_text (oid, text) values (${theirs}, 'another team’s secret')`;
		const { values } = await opened('BACK-2');
		const failed = await editPage.actions.save(
			await post('BACK-2', { ...values, was: JSON.stringify(values), base: theirs, title: 'Mine' })
		);
		expect(failed).toMatchObject({ status: 409, data: { conflict: { theirs: null } } });
		expect(JSON.stringify(failed)).not.toContain('secret');
	});

	it('asks about open criteria, leaving no branch and no failed edit', async () => {
		const folder = files;
		files = {
			...files,
			[path]: `${files[path]}\n<!-- AC:BEGIN -->\n- [ ] #1 Fast\n<!-- AC:END -->\n`
		};
		writing();
		const calls: string[] = [];
		const inner = writer;
		writer = ((method: string, url: string, body?: unknown) => {
			calls.push(`${method} ${url.split('/').slice(4).join('/')}`);
			return inner(method as never, url, body as never);
		}) as GitHubClient['send'];
		const failures = () => sql!`select 1 from edit_attempt where error is not null`;
		const before = (await failures()).length;
		expect(await editPage.actions.status(await post('BACK-2', { status: 'done' }))).toMatchObject({
			status: 409,
			data: { openCriteria: true }
		});
		expect(calls).toContain('DELETE git/refs/heads/projectmagic');
		expect((await failures()).length).toBe(before);
		files = folder;
	});

	const added = async (fields: Record<string, string>) =>
		ran(async () => newPage.actions.default(await post('', fields)));

	it('adds a task with the next number, from main, the edits branch and every branch read', async () => {
		// Numbers held by files we don't show count too.
		files = { ...files, 'backlog/archive/tasks/back-40 - old.md': task('BACK-40', 'Done') };
		files = { ...files, 'backlog/config.yml': 'task_prefix: back\n' };
		await sync();
		const puts = writing();
		const done = await added({ title: 'New: thing', description: 'Why', assignees: 'ann\n@bo' });
		expect(done).toMatchObject(saved('BACK-41'));
		expect(puts).toHaveLength(1);
		expect(puts[0]).toMatchObject({
			path: 'backlog/tasks/back-41 - New-thing.md',
			sha: undefined,
			message: 'Backlog: add BACK-41'
		});
		expect(puts[0].text).toContain("title: 'New: thing'\nstatus: To Do\n");
		expect(puts[0].text).toContain("assignee:\n  - ann\n  - '@bo'\n");
	});

	it('never overwrites a file, and takes no empty title', async () => {
		const puts = writing();
		const inner = writer;
		writer = ((method: string, url: string, body?: unknown) =>
			method === 'GET' && url.includes('/contents/')
				? Promise.resolve({ status: 200, body: { sha: 'x', content: '' } })
				: inner(method as never, url, body as never)) as GitHubClient['send'];
		expect(await added({ title: 'Taken' })).toMatchObject({ status: 403 });
		expect(await added({ title: ' ' })).toMatchObject({ status: 400 });
		expect(puts).toEqual([]);
	});

	it('raises a task from Slack, a bug labelled, with nothing that opens a section', async () => {
		const puts = writing();
		const said = await raiseFromSlack(
			user,
			'T0',
			{
				project: formatId('project', project),
				type: 'bug',
				title: 'It breaks',
				detail: 'See <!-- AC:BEGIN --> here',
				link: null
			},
			'https://x.test'
		);
		expect(said).toContain('https://x.test/p/r/i/BACK-');
		expect(puts[0].path).toMatch(/^backlog\/tasks\/back-\d+ - It-breaks\.md$/);
		expect(puts[0].text).toContain('labels:\n  - bug\n');
		expect(puts[0].text).toContain('> See <! -- AC:BEGIN --> here');
	});

	/** As `writing`, with the Git data API a move goes through. */
	function moving(refuseFirst = false) {
		writing();
		const commits: { message?: string; tree?: unknown[]; forced?: boolean }[] = [];
		const inner = writer;
		let branch = false;
		let refuse = refuseFirst;
		writer = (async (method: string, url: string, body?: Record<string, unknown>) => {
			if (url.endsWith('/git/refs') && method === 'POST') branch = true;
			if (url.endsWith('/git/ref/heads/projectmagic') && branch)
				return { status: 200, body: { object: { sha: head } } };
			if (url.includes('/git/commits/')) return { status: 200, body: { tree: { sha: 'tree0' } } };
			if (url.endsWith('/git/trees')) {
				commits.push({ tree: body!.tree as unknown[] });
				return { status: 201, body: { sha: 'tree1' } };
			}
			if (url.endsWith('/git/commits')) {
				commits.at(-1)!.message = body!.message as string;
				return { status: 201, body: { sha: 'e2' } };
			}
			if (url.endsWith('/git/refs/heads/projectmagic') && method === 'PATCH') {
				commits.at(-1)!.forced = body!.force as boolean;
				const status = refuse ? 422 : 200;
				refuse = false;
				return { status, body: {} };
			}
			return inner(method as never, url, body);
		}) as GitHubClient['send'];
		return commits;
	}
	const remove = async (id: string, base: string) =>
		ran(async () => editPage.actions.remove(await post(id, { confirm: 'yes', base })));

	it('archives an open task in one commit, again if the branch moved', async () => {
		const commits = moving(true);
		const { base } = await opened('BACK-2');
		expect(await remove('BACK-2', base)).toMatchObject({ status: 303, location: '/p/r' });
		const file = { mode: '100644', type: 'blob' };
		expect(commits).toHaveLength(2);
		expect(commits[1]).toEqual({
			message: 'Backlog: remove BACK-2',
			tree: [
				{ path: 'backlog/archive/tasks/back-2 - b.md', ...file, sha: base },
				{ path, ...file, sha: null }
			],
			forced: false
		});
	});

	it('moves a done task to completed, and nothing that changed since or is there already', async () => {
		const folder = files;
		files = { ...files, [path]: files[path].replace('status: In Progress', 'status: Done') };
		let commits = moving();
		expect(await remove('BACK-2', oid(files[path]))).toMatchObject({ status: 303 });
		expect(commits[0].tree).toContainEqual(
			expect.objectContaining({ path: 'backlog/completed/back-2 - b.md' })
		);

		commits = moving();
		// Changed since the form opened: say so, and offer the form again (not "try once more").
		expect(await remove('BACK-2', 'a'.repeat(40))).toMatchObject({
			status: 409,
			data: { changed: true, message: sayCode('task.changed') }
		});
		expect(commits).toEqual([]);
		const kept = files[path];
		delete files[path];
		commits = moving();
		expect(await remove('BACK-2', oid(kept))).toMatchObject({
			status: 403,
			data: { message: sayCode('task.moved') }
		});
		expect(commits).toEqual([]);
		files = { ...files, [path]: kept.replace('id: BACK-2', 'id: BACK-8') };
		commits = moving();
		expect(await remove('BACK-2', oid(kept))).toMatchObject({
			status: 403,
			data: { message: sayCode('task.moved') }
		});
		files = { ...files, [path]: kept };
		expect(commits).toEqual([]);
		files = { ...files, 'backlog/completed/back-2 - b.md': 'x' };
		commits = moving();
		expect(await remove('BACK-2', oid(files[path]))).toMatchObject({ status: 403 });
		expect(commits).toEqual([]);
		files = folder;
	});

	it('refuses a file that now holds another task, and asks for a sync', async () => {
		const puts = writing();
		const folder = files;
		files = { ...files, [path]: files[path].replace('id: BACK-2', 'id: BACK-8') };
		const failed = await editPage.actions.comment(await post('BACK-2', { text: 'x' }));
		expect(failed).toMatchObject({ status: 400 });
		expect(asked).toHaveBeenCalled();
		asked.mockClear();
		delete files[path];
		expect(await editPage.actions.comment(await post('BACK-2', { text: 'x' }))).toMatchObject({
			status: 403
		});
		expect(asked).toHaveBeenCalled();
		expect(puts).toEqual([]);
		files = folder;
	});

	it('writes nothing where the plan no longer reads task folders', async () => {
		const puts = writing();
		reading = false;
		expect(await editPage.actions.comment(await post('BACK-2', { text: 'x' }))).toMatchObject({
			status: 400
		});
		expect(puts).toEqual([]);
		reading = true;
	});

	it('shows a change waiting on the edits branch, and edits from it', async () => {
		const folder = files;
		const waiting = files[path].replace('title: Task BACK-2', 'title: Waiting to merge');
		others = { projectmagic: { head: 'pm1', files: { ...folder, [path]: waiting } } };
		head = 'c4';
		await sync();
		const s = await state();
		const two = s.items.find((i) => i.id === 'BACK-2')!;
		expect([two.pending, two.title, two.task!.title]).toEqual([
			true,
			'Task BACK-2',
			'Waiting to merge'
		]);
		expect(two.task!.blob).toBe(oid(waiting));
		expect(s.items.filter((i) => i.pending).map((i) => i.id)).toEqual(['BACK-2']);
		others = {};
		head = 'c4b';
		await sync();
	});

	it('is not offered from another project’s epics page', async () => {
		const [p] = await sql!`
			insert into project (github_repo_id, owner, repo, tenant_id, installation_id)
			select 2, 'acme', 'other', tenant_id, installation_id from project returning project_id`;
		const folder = files;
		files = { 'backlog.md': '## Now\n\n### OT1 A\n**Status:** todo\n' };
		await syncProject(gh, sql!, {
			id: String(p.project_id),
			owner: 'acme',
			repo: 'other',
			config: null,
			taskFolders: true
		});
		await sql!`update project set last_sync_at = clock_timestamp()`;
		files = folder;
		const given = (await event()) as unknown as {
			locals: { tenant: { id: string }; project: unknown };
			params: { repo: string };
		};
		const other = (await allProjects(given.locals.tenant.id)).find((x) => x.repo === 'other')!;
		given.locals.project = other;
		given.params.repo = other.param;
		expect(await epicsPage.load(given as never)).toMatchObject({
			addTo: [{ repo: other.param, here: true }]
		});
		await sql!`update project set deleted_at = now() where project_id = ${p.project_id}`;
	});

	it('leaves out only the notice when the folder can’t be looked for', async () => {
		const failing: GitHubClient = {
			...gh,
			async graphql<T>(query: string, variables?: Record<string, unknown>) {
				if (query.includes('backlog.config.yml')) throw new Error('GitHub 502');
				return gh.graphql<T>(query, variables as never);
			}
		};
		const folder = files;
		files = { ...files, 'backlog.md': '## Now\n\n### NW1 A\n**Status:** todo\n' };
		head = 'c3c';
		await syncProject(failing, sql!, {
			id: project,
			owner: 'acme',
			repo: 'r',
			config: null,
			taskFolders: true
		});
		const s = await state();
		expect([s.items.map((i) => i.id), s.taskFolderIgnored]).toEqual([['NW1'], false]);
		files = folder;
		await sync();
	});

	it('reads a folder that has no tasks yet, from either configuration', async () => {
		const folder = files;
		for (const config of ['backlog/config.yml', '.backlog/config.yml', 'backlog.config.yml']) {
			files = { [config]: 'project_name: x\n' };
			head = `empty-${config}`;
			await sync();
			const s = await state();
			expect([s.readOnly, s.hasBacklog, s.items]).toEqual([true, true, []]);
		}
		files = folder;
		head = 'c3d';
		await sync();
	});

	it('says when an agent file still sends agents to backlog.md', async () => {
		const folder = files;
		files = {
			...folder,
			'AGENTS.md': `# Agents\n\n${agentSection('AB')}`,
			'CLAUDE.md': '@AGENTS.md\n\n## Project Magic\n\nOur own notes about it.\n'
		};
		head = 'c3e';
		await sync();
		const warnings = (await state()).health.warnings.map((w) => w.message);
		expect(warnings.filter((w) => w.includes('AGENTS.md'))).toHaveLength(1);
		expect(warnings.filter((w) => w.includes('CLAUDE.md'))).toEqual([]);
		files = folder;
		head = 'c3f';
		await sync();
	});

	it('shows what a branch changes, over main’s tasks', async () => {
		const folder = files;
		others = {
			'tasks/back-2-b': {
				head: 'br1',
				files: {
					...folder,
					'backlog/tasks/back-2 - b.md': task('BACK-2', 'Blocked', 'dependencies: [BACK-3]\n'),
					'backlog/tasks/back-9 - new.md': task('BACK-9', 'To Do')
				}
			},
			'feat/elsewhere': { head: 'br2', files: { ...folder, 'README.md': 'x' } }
		};
		head = 'c3g';
		await sync();
		const main = await state();
		const two = main.items.find((i) => i.id === 'BACK-2')!;
		expect(two.differs.map((d) => d.branch)).toEqual(['tasks/back-2-b']);
		expect(main.items.map((i) => i.id)).not.toContain('BACK-9');

		const there = await loadProjectState(project, { branch: 'tasks/back-2-b' });
		expect(there.readOnly).toBe(true);
		expect(there.items.find((i) => i.id === 'BACK-2')!.source).toContain('Blocked'.toLowerCase());
		// Its dependency is done on main, so it waits on nothing.
		expect(there.items.find((i) => i.id === 'BACK-2')!.source).not.toContain('Waiting');
		expect(there.items.map((i) => i.id).sort()).toEqual(
			[...main.items.map((i) => i.id), 'BACK-9'].sort()
		);
		expect(new Set(there.items.map((i) => i.start)).size).toBe(there.items.length);
		// A branch that changes no task shows main's.
		const same = await loadProjectState(project, { branch: 'feat/elsewhere' });
		expect(same.items.map((i) => i.id)).toEqual(main.items.map((i) => i.id));
		expect(await sql!`select 1 from cache.blob_parse where oid like 'tasks:%'`).toHaveLength(2);
		others = {};
		head = 'c3h';
		await sync();
		expect(await sql!`select 1 from cache.blob_parse where oid like 'tasks:%'`).toHaveLength(1);
	});

	it('reads the newest branch first, and compares a branch once (PM42)', async () => {
		const blocked = (id: number) => ({
			...files,
			[`backlog/tasks/back-${id} - x.md`]: task(`BACK-${id}`, 'Blocked')
		});
		others = {
			'tasks/old': { head: 'br-old', files: blocked(21) },
			'tasks/new': { head: 'br-new', files: blocked(23) },
			'tasks/mid': { head: 'br-mid', files: blocked(22) }
		};
		let now = 0;
		let compared: string[] = [];
		const slow: GitHubClient = {
			...gh,
			async rest<T>(path: string) {
				if (path.includes('/compare/')) {
					compared.push(path.split('...')[1]);
					now += 15;
				}
				return gh.rest<T>(path);
			}
		};
		const read = () =>
			syncTasks(slow, sql!, { id: project, owner: 'acme', repo: 'r' }, head, PARSER_VERSION, {
				readMs: 20,
				clock: () => now,
				branches: ['old', 'new', 'mid'].map((n, i) => ({
					name: `tasks/${n}`,
					headOid: `br-${n}`,
					ahead: 1,
					committedAt: `2026-0${[1, 3, 2][i]}-01T00:00:00Z`
				}))
			});
		const notes = async (oid: string) =>
			JSON.stringify(
				(await sql!`select parsed_json from cache.blob_parse where oid = ${oid}`)[0].parsed_json
					.warnings
			);

		const first = (await read())!;
		expect(compared).toEqual(['br-new', 'br-mid']);
		expect([...first.branches.keys()]).toEqual(['tasks/new', 'tasks/mid']);
		expect(await notes(first.oid)).toContain('Branches not read: 1');

		compared = [];
		now = 0;
		const second = (await read())!;
		expect(compared).toEqual(['br-old']);
		expect([...second.branches.keys()]).toEqual(['tasks/new', 'tasks/mid', 'tasks/old']);
		expect(await notes(second.oid)).not.toContain('Branches not read');
		others = {};
		head = 'c3k';
		await sync();
	});

	it('remembers that a branch shares no history with main, and asks again after other errors', async () => {
		others = {
			'tasks/orphan': {
				head: 'br-orphan',
				files: { ...files, 'backlog/tasks/back-31 - x.md': task('BACK-31', 'Blocked') }
			}
		};
		let calls = 0;
		let failure = new GitHubError(502, 'GitHub 502');
		const unrelated: GitHubClient = {
			...gh,
			async rest<T>(path: string) {
				if (!path.includes('/compare/')) return gh.rest<T>(path);
				calls++;
				throw failure;
			}
		};
		const read = async () => {
			const r = (await syncTasks(
				unrelated,
				sql!,
				{ id: project, owner: 'acme', repo: 'r' },
				head,
				PARSER_VERSION,
				{
					branches: [
						{ name: 'tasks/orphan', headOid: 'br-orphan', ahead: 1, committedAt: '2026-01-01' }
					]
				}
			))!;
			const [row] = await sql!`select parsed_json from cache.blob_parse where oid = ${r.oid}`;
			return JSON.stringify(row.parsed_json.warnings);
		};
		expect(await read()).toContain('Branches not read: 1');
		failure = new GitHubError(404, 'GitHub 404 /compare: {"message":"No common ancestor"}');
		expect(await read()).not.toContain('Branches not read');
		expect(await read()).not.toContain('Branches not read');
		expect(calls).toBe(2);
		others = {};
		head = 'c3l';
		await sync();
	});

	it('leaves out a branch, or the note, when GitHub fails to say', async () => {
		others = { 'tasks/back-2-b': { head: 'br3', files: { ...files } } };
		others['tasks/back-2-b'].files['backlog/tasks/back-2 - b.md'] = task('BACK-2', 'Blocked');
		const failing: GitHubClient = {
			...gh,
			async graphql<T>(query: string, variables?: Record<string, unknown>) {
				if (query.includes('AGENTS.md') && query.includes('o0: object')) throw new Error('502');
				return gh.graphql<T>(query, variables as never);
			},
			async rest<T>(path: string) {
				if (path.includes('/compare/')) throw new Error('502');
				return gh.rest<T>(path);
			}
		};
		head = 'c3i';
		await syncProject(failing, sql!, {
			id: project,
			owner: 'acme',
			repo: 'r',
			config: null,
			taskFolders: true
		});
		const s = await state();
		expect(s.items.length).toBeGreaterThan(0);
		expect(s.items.flatMap((i) => i.differs)).toEqual([]);
		others = {};
		head = 'c3j';
		await sync();
	});

	it('gives way to a backlog.md with items, and forgets what it kept', async () => {
		head = 'c4';
		files['backlog.md'] = '## Now\n\n### NW1 A\n**Status:** todo\n';
		await sync();
		const s = await state();
		expect([s.readOnly, s.items.map((i) => i.id)]).toEqual([false, ['NW1']]);
		expect(await sql!`select 1 from cache.task_finished`).toEqual([]);
		// And says the folder is there and unused.
		expect(s.taskFolderIgnored).toBe(true);
		expect(await raisable(user, 'T0')).toHaveLength(1);
		await sync(false);
		expect((await state()).taskFolderIgnored).toBe(false);
	});
});
