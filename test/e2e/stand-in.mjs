// GitHub and Postmark, stood in for (PM100). Playwright's web server loads this before the app
// (`NODE_OPTIONS=--import`, playwright.config.ts), so the production build runs as it is and only
// `fetch` to those two answers from here. It keeps real repositories in memory: commits with files,
// branches, pull requests and squash merges, enough for connecting, syncing and every kind of edit.
// Anything else it is asked for is a 404, which the app must take as GitHub's own.
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/** People who can sign in: their login is also the code GitHub's page would send back. */
const PEOPLE = {
	'ada-demo': { id: 900001, name: 'Ada Admin' },
	'bo-demo': { id: 900002, name: 'Bo Editor' },
	'fay-e2e': { id: 910001, name: 'Fay Founder' },
	'gus-e2e': { id: 920001, name: 'Gus Grower' }
};
/** The seed's installation (src/lib/server/seed.ts), and one Fay makes on her own account. */
const INSTALLATIONS = [
	{ id: 900000, login: 'acme-demo', accountId: 900010, type: 'Organization', owner: 'ada-demo' },
	{ id: 910000, login: 'fay-e2e', accountId: 910001, type: 'User', owner: 'fay-e2e' },
	{ id: 920000, login: 'gus-e2e', accountId: 920001, type: 'User', owner: 'gus-e2e' }
];
/** Where the emails it was given to send are written, for the tests to read. */
const MAIL = process.env.E2E_MAIL;

const blobOid = (text) =>
	createHash('sha1')
		.update(`blob ${Buffer.byteLength(text)}\0${text}`)
		.digest('hex');

class Repo {
	commits = new Map();
	refs = new Map();
	pulls = [];
	trees = new Map();
	blobs = new Map();
	constructor(id, owner, name, files) {
		Object.assign(this, { id, owner, name });
		this.refs.set('main', this.commit([], files, 'Start'));
	}
	commit(parents, files, message) {
		const sha = createHash('sha1')
			.update(`${this.name} ${this.commits.size} ${message}`)
			.digest('hex');
		for (const text of Object.values(files)) this.blobs.set(blobOid(text), text);
		this.commits.set(sha, { sha, parents, files, message, date: new Date().toISOString() });
		return sha;
	}
	at(ref) {
		return this.commits.get(this.refs.get(ref) ?? ref);
	}
	ancestors(sha) {
		const seen = new Set();
		const queue = [sha];
		for (let s; (s = queue.pop());) {
			if (seen.has(s)) continue;
			seen.add(s);
			queue.push(...this.commits.get(s).parents);
		}
		return seen;
	}
	compare(base, head) {
		const [b, h] = [this.ancestors(this.at(base).sha), this.ancestors(this.at(head).sha)];
		return {
			ahead_by: [...h].filter((s) => !b.has(s)).length,
			behind_by: [...b].filter((s) => !h.has(s)).length
		};
	}
	pull(p) {
		const head = this.commits.get(p.head);
		const base = this.commits.get(p.base);
		const changed = Object.keys(head.files).filter((f) => head.files[f] !== base.files[f]);
		const full = `${this.owner}/${this.name}`;
		return {
			number: p.number,
			title: p.title,
			body: p.body,
			html_url: `https://github.com/${full}/pull/${p.number}`,
			state: p.state,
			draft: false,
			merged_at: p.mergedAt ?? null,
			changed_files: changed.length,
			commits: this.between(p).length,
			files: changed.map((filename) => ({
				filename,
				status: filename in base.files ? 'modified' : 'added'
			})),
			head: { ref: p.branch, sha: p.head, repo: { full_name: full } },
			base: { ref: 'main', repo: { full_name: full, default_branch: 'main' } }
		};
	}
	between(p) {
		const before = this.ancestors(p.base);
		return [...this.ancestors(p.head)].filter((s) => !before.has(s)).map((sha) => ({ sha }));
	}
}

const fixture = (repo) =>
	Object.fromEntries(
		readdirSync(`test/fixtures/${repo}/main`).map((f) => [
			f,
			readFileSync(`test/fixtures/${repo}/main/${f}`, 'utf8')
		])
	);
// The seeded projects, with the files the seed put in the database, and one with a built item.
const REPOS = [
	new Repo(900100, 'acme-demo', 'orchard', fixture('orchard')),
	new Repo(900101, 'acme-demo', 'lantern', fixture('lantern')),
	new Repo(910100, 'fay-e2e', 'kiln', {
		'README.md': '# Kiln\n',
		'backlog.md':
			'# Backlog\n\n## Now\n\n### KI1 Glaze recipes\n**Status:** built · **Size:** S\n\nKeep each glaze with its firing temperature.\n'
	}),
	// Tasks in a Backlog.md folder (PM42).
	new Repo(920100, 'gus-e2e', 'tray', {
		'backlog/config.yml': 'statuses: ["To Do", "In Progress", "Done"]\n',
		'backlog/tasks/task-1 - Sow-beans.md':
			"---\nid: TASK-1\ntitle: Sow beans\nstatus: To Do\nassignee: []\ncreated_date: '2026-10-01'\nlabels: []\ndependencies: []\n---\n\n## Acceptance Criteria\n<!-- AC:BEGIN -->\n- [ ] #1 Soaked overnight\n<!-- AC:END -->\n"
	})
];

/** A folder at a commit as GraphQL gives a tree, or null. Its id changes with anything under it. */
function tree(files, dir, deep = true) {
	const under = Object.keys(files).filter((f) => f.startsWith(`${dir}/`));
	if (!under.length) return null;
	const names = new Set(under.map((f) => f.slice(dir.length + 1).split('/')[0]));
	return {
		entries: [...names].map((name) => {
			const path = `${dir}/${name}`;
			if (files[path] !== undefined) return { name, type: 'blob', oid: blobOid(files[path]) };
			const inside = Object.entries(files).filter(([f]) => f.startsWith(`${path}/`));
			return {
				name,
				type: 'tree',
				oid: blobOid(JSON.stringify(inside)),
				object: deep ? tree(files, path, false) : null
			};
		})
	};
}
const repoOf = (owner, name) => REPOS.find((r) => r.owner === owner && r.name === name);
const reposOf = (login) => REPOS.filter((r) => r.owner === login);

const json = (status, body) =>
	new Response(status === 204 ? null : JSON.stringify(body ?? {}), {
		status,
		headers: { 'content-type': 'application/json' }
	});
const missing = () => json(404, { message: 'Not Found' });

const installation = (i) => ({
	id: i.id,
	account: { login: i.login, id: i.accountId, type: i.type },
	repository_selection: 'selected',
	suspended_at: null
});
const listed = (r) => ({
	id: r.id,
	name: r.name,
	owner: { login: r.owner },
	archived: false,
	default_branch: 'main',
	permissions: { admin: true, maintain: true, push: true, triage: true, pull: true }
});

/** The queries the sync makes (src/lib/server/sync.ts), by the fields each one names. */
function graphql({ query, variables }) {
	const repo = repoOf(variables.owner, variables.name);
	if (!repo) return json(200, { errors: [{ type: 'NOT_FOUND', message: 'no repository' }] });
	if (query.includes('refs(refPrefix')) {
		const paths = [...query.matchAll(/(f\d+): file\(path: ("[^"]*")\)/g)];
		const nodes = [...repo.refs].map(([name, sha]) => {
			const c = repo.commits.get(sha);
			const diff = repo.compare(name, 'main');
			return {
				name,
				compare: { aheadBy: diff.ahead_by, behindBy: diff.behind_by },
				target: {
					oid: sha,
					committedDate: c.date,
					messageHeadline: c.message.split('\n')[0],
					...Object.fromEntries(
						paths.flatMap(([, alias, path]) => {
							const text = c.files[JSON.parse(path)];
							return text === undefined ? [] : [[alias, { oid: blobOid(text) }]];
						})
					)
				},
				associatedPullRequests: { nodes: [] }
			};
		});
		return json(200, {
			data: {
				repository: {
					defaultBranchRef: { name: 'main' },
					refs: { pageInfo: { hasNextPage: false, endCursor: null }, nodes }
				}
			}
		});
	}
	const out = {};
	for (const [, alias, by, value] of query.matchAll(
		/(\w+): object\((oid|expression): ("[^"]*")\)/g
	)) {
		const v = JSON.parse(value);
		// A blob may be asked for by its id either way.
		if (by === 'oid' || !v.includes(':')) {
			const text = repo.blobs.get(v);
			out[alias] = repo.commits.has(v)
				? { associatedPullRequests: { nodes: [] } }
				: text === undefined
					? null
					: { text };
		} else {
			const [sha, path] = [v.slice(0, v.indexOf(':')), v.slice(v.indexOf(':') + 1)];
			const files = repo.at(sha)?.files ?? {};
			const text = files[path];
			out[alias] = text === undefined ? tree(files, path) : { oid: blobOid(text), text };
		}
	}
	return Object.keys(out).length
		? json(200, { data: { repository: out } })
		: json(200, { errors: [{ type: 'UNSUPPORTED', message: 'not stood in for' }] });
}

function repository(repo, method, path, query, body) {
	let m;
	const ref = query.get('ref') ?? 'main';
	if (path === '' && method === 'GET') return json(200, listed(repo));
	if (path === '/commits' && method === 'GET') {
		const line = [];
		for (let c = repo.at(query.get('sha') ?? 'main'); c; c = repo.commits.get(c.parents[0]))
			line.push({
				sha: c.sha,
				parents: c.parents.map((sha) => ({ sha })),
				commit: { committer: { date: c.date }, author: { date: c.date }, message: c.message }
			});
		return json(200, line);
	}
	if ((m = path.match(/^\/git\/ref\/heads\/(.+)$/)) && method === 'GET')
		return repo.refs.has(m[1]) ? json(200, { object: { sha: repo.refs.get(m[1]) } }) : missing();
	// The Git data API, for a move in one commit. A tree is held until a commit names it.
	if ((m = path.match(/^\/git\/commits\/(\w+)$/)) && method === 'GET')
		return repo.commits.has(m[1]) ? json(200, { tree: { sha: m[1] } }) : missing();
	if (path === '/git/trees' && method === 'POST') {
		const files = { ...repo.commits.get(body.base_tree).files };
		for (const f of body.tree)
			if (f.sha === null) delete files[f.path];
			else files[f.path] = repo.blobs.get(f.sha);
		const sha = `tree${repo.trees.size}`;
		repo.trees.set(sha, files);
		return json(201, { sha });
	}
	if (path === '/git/commits' && method === 'POST')
		return json(201, {
			sha: repo.commit(body.parents, repo.trees.get(body.tree), body.message)
		});
	if (path === '/git/refs' && method === 'POST') {
		const name = body.ref.replace('refs/heads/', '');
		if (repo.refs.has(name)) return json(422, { message: 'Reference already exists' });
		repo.refs.set(name, body.sha);
		return json(201, {});
	}
	if ((m = path.match(/^\/git\/refs\/heads\/(.+)$/))) {
		if (method === 'DELETE') return repo.refs.delete(m[1]) ? json(204) : missing();
		if (method === 'PATCH') {
			if (!body.force && !repo.ancestors(body.sha).has(repo.refs.get(m[1])))
				return json(422, { message: 'Update is not a fast forward' });
			repo.refs.set(m[1], body.sha);
			for (const p of repo.pulls) if (p.state === 'open' && p.branch === m[1]) p.head = body.sha;
			return json(200, {});
		}
	}
	if ((m = path.match(/^\/compare\/(.+)\.\.\.(.+)$/))) return json(200, repo.compare(m[1], m[2]));
	if (path === '/contents' && method === 'GET')
		return json(
			200,
			Object.keys(repo.at(ref).files).map((name) => ({ name, type: 'file' }))
		);
	if ((m = path.match(/^\/contents\/(.+)$/))) {
		const branch = method === 'PUT' ? (body.branch ?? 'main') : ref;
		const now = repo.at(branch);
		const text = now?.files[m[1]];
		if (method === 'GET')
			return text === undefined
				? missing()
				: json(200, {
						sha: blobOid(text),
						content: Buffer.from(text).toString('base64'),
						encoding: 'base64'
					});
		// The blob's sha is GitHub's compare-and-swap: a write based on an older one is refused.
		if ((text === undefined ? undefined : blobOid(text)) !== body.sha)
			return json(409, { message: `${m[1]} does not match ${body.sha}` });
		const next = Buffer.from(body.content, 'base64').toString('utf8');
		const sha = repo.commit([now.sha], { ...now.files, [m[1]]: next }, body.message);
		repo.refs.set(branch, sha);
		for (const p of repo.pulls) if (p.state === 'open' && p.branch === branch) p.head = sha;
		return json(200, { commit: { sha } });
	}
	if (path === '/pulls' && method === 'GET') {
		const branch = query.get('head')?.split(':')[1];
		return json(
			200,
			repo.pulls
				.filter(
					(p) => p.state === (query.get('state') ?? 'open') && (!branch || p.branch === branch)
				)
				.map((p) => repo.pull(p))
		);
	}
	if (path === '/pulls' && method === 'POST') {
		const p = {
			number: repo.pulls.length + 1,
			title: body.title,
			body: body.body,
			branch: body.head,
			head: repo.refs.get(body.head),
			base: repo.refs.get('main'),
			state: 'open'
		};
		repo.pulls.push(p);
		return json(201, repo.pull(p));
	}
	if ((m = path.match(/^\/pulls\/(\d+)(\/\w+)?$/))) {
		const p = repo.pulls[Number(m[1]) - 1];
		if (!p) return missing();
		if (!m[2] && method === 'GET') return json(200, repo.pull(p));
		if (!m[2] && method === 'PATCH') return json(200, repo.pull(Object.assign(p, body)));
		if (m[2] === '/files') return json(200, repo.pull(p).files);
		if (m[2] === '/commits') return json(200, repo.between(p));
		if (m[2] === '/reviews') return json(200, []);
		if (m[2] === '/merge' && method === 'PUT') {
			if (body.sha && body.sha !== p.head)
				return json(409, { message: 'Head branch was modified.' });
			if (repo.compare('main', p.head).behind_by)
				return json(405, { message: 'Pull Request is not mergeable' });
			const files = repo.commits.get(p.head).files;
			const message = [body.commit_title, body.commit_message].filter(Boolean).join('\n\n');
			const sha = repo.commit([repo.refs.get('main')], files, message);
			repo.refs.set('main', sha);
			Object.assign(p, { state: 'closed', mergedAt: new Date().toISOString() });
			return json(200, { sha, merged: true });
		}
	}
	return missing();
}

function github(method, url, token, body) {
	const path = decodeURIComponent(url.pathname);
	const me = token?.startsWith('user-') ? token.slice(5) : null;
	const app = token?.startsWith('app-') ? Number(token.slice(4)) : null;
	const seen = INSTALLATIONS.filter((i) => i.owner === me);
	let m;
	if (path === '/graphql') return graphql(body);
	if (path === '/user')
		return me ? json(200, { login: me, ...PEOPLE[me] }) : json(401, { message: 'Bad credentials' });
	if ((m = path.match(/^\/users\/([\w-]+)$/)))
		return PEOPLE[m[1]] ? json(200, { login: m[1], type: 'User', ...PEOPLE[m[1]] }) : missing();
	if (path === '/user/installations') return json(200, { installations: seen.map(installation) });
	if ((m = path.match(/^\/user\/installations\/(\d+)\/repositories$/))) {
		const i = seen.find((x) => x.id === Number(m[1]));
		return i ? json(200, { repositories: reposOf(i.login).map(listed) }) : missing();
	}
	if ((m = path.match(/^\/user\/memberships\/orgs\/(.+)$/)))
		return seen.some((i) => i.login === m[1])
			? json(200, { state: 'active', role: 'admin' })
			: missing();
	if (path === '/app/installations') return json(200, INSTALLATIONS.map(installation));
	if ((m = path.match(/^\/app\/installations\/(\d+)(\/access_tokens)?$/))) {
		const i = INSTALLATIONS.find((x) => x.id === Number(m[1]));
		if (!i) return missing();
		return m[2]
			? json(201, {
					token: `app-${i.id}`,
					expires_at: new Date(Date.now() + 3_600_000).toISOString()
				})
			: json(200, installation(i));
	}
	if (path === '/installation/repositories') {
		const i = INSTALLATIONS.find((x) => x.id === app);
		return json(200, { repositories: i ? reposOf(i.login).map(listed) : [] });
	}
	if ((m = path.match(/^\/repos\/([^/]+)\/([^/]+)(\/.*)?$/))) {
		const repo = repoOf(m[1], m[2]);
		return repo ? repository(repo, method, m[3] ?? '', url.searchParams, body) : missing();
	}
	return missing();
}

const mail = [];
const real = globalThis.fetch;
globalThis.fetch = async (input, init) => {
	const req = input instanceof Request ? input : null;
	const url = new URL(req?.url ?? String(input));
	if (!['api.github.com', 'github.com', 'api.postmarkapp.com'].includes(url.hostname))
		return real(input, init);
	const method = init?.method ?? req?.method ?? 'GET';
	const text = init?.body ?? (req ? await req.text() : '');
	const body = text ? JSON.parse(String(text)) : undefined;
	if (url.hostname === 'api.postmarkapp.com') {
		mail.push({ to: body.To, subject: body.Subject, text: body.TextBody });
		if (MAIL) {
			mkdirSync(dirname(MAIL), { recursive: true });
			writeFileSync(MAIL, JSON.stringify(mail));
		}
		return json(200, { ErrorCode: 0, Message: 'OK' });
	}
	if (url.hostname === 'github.com') {
		// The OAuth exchange: the code, and later the refresh token, names the person.
		const login = body?.code ?? body?.refresh_token?.replace(/^refresh-/, '');
		return PEOPLE[login]
			? json(200, {
					access_token: `user-${login}`,
					expires_in: 28_800,
					refresh_token: `refresh-${login}`,
					refresh_token_expires_in: 15_897_600
				})
			: json(200, { error: 'bad_verification_code' });
	}
	const headers = new Headers(init?.headers ?? req?.headers);
	const token = headers.get('authorization')?.replace(/^(token|bearer) /i, '');
	return github(method, url, token, body);
};
