// Spike 0.4 (PM71), second part: the Project Magic App merges, as a bypass actor on a ruleset.
// Set-up is done as the gh user; only the merge uses the App, with a token limited to the one
// repository. It changes that repository's protection, so it refuses a name not ending in -test.
//   node --env-file=.env bypass.mjs <owner>/<repo>-test [case letters]
import { execFileSync } from 'node:child_process';
import { createSign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { decide } from './decide.mjs';

const [repo, ...only] = process.argv.slice(2);
if (!repo?.endsWith('-test')) throw new Error('Give a scratch repository whose name ends in -test');
const appId = Number(process.env.GITHUB_APP_ID);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function call(token, method, path, body) {
	const res = await fetch(`https://api.github.com${path}`, {
		method,
		headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json' },
		body: body && JSON.stringify(body)
	});
	const text = await res.text();
	const json = text ? JSON.parse(text) : null;
	return { ok: res.ok, status: res.status, body: json, message: `${res.status} ${json?.message}` };
}
const must = (r, what) => {
	if (!r.ok) throw new Error(`${what}: ${r.message} ${JSON.stringify(r.body?.errors ?? '')}`);
	return r.body;
};

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const now = Math.floor(Date.now() / 1000);
const unsigned = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({ iat: now - 30, exp: now + 300, iss: appId })}`;
const key = readFileSync(process.env.GITHUB_APP_PRIVATE_KEY_PATH, 'utf8');
const jwt = `${unsigned}.${createSign('RSA-SHA256').update(unsigned).sign(key, 'base64url')}`;
const install = must(await call(jwt, 'GET', `/repos/${repo}/installation`), 'installation');
const token = must(
	await call(jwt, 'POST', `/app/installations/${install.id}/access_tokens`, {
		repositories: [repo.split('/')[1]]
	}),
	'token'
).token;
const userToken = execFileSync('gh', ['auth', 'token'], { encoding: 'utf8' }).trim();
const me = (method, path, body) => call(userToken, method, `/repos/${repo}${path}`, body);
const app = (method, path, body) => call(token, method, `/repos/${repo}${path}`, body);
console.log(JSON.stringify({ app: install.app_slug, permissions: install.permissions }));

const bypass = { actor_id: appId, actor_type: 'Integration', bypass_mode: 'pull_request' };
const ruleset = (bypass_actors, { codeOwner = false, check = null } = {}) => ({
	name: 'spike',
	target: 'branch',
	enforcement: 'active',
	bypass_actors,
	conditions: { ref_name: { include: ['~DEFAULT_BRANCH'], exclude: [] } },
	rules: [
		{
			type: 'pull_request',
			parameters: {
				required_approving_review_count: 1,
				dismiss_stale_reviews_on_push: false,
				require_code_owner_review: codeOwner,
				require_last_push_approval: false,
				required_review_thread_resolution: false
			}
		},
		...(check
			? [
					{
						type: 'required_status_checks',
						parameters: {
							strict_required_status_checks_policy: false,
							required_status_checks: [{ context: check }]
						}
					}
				]
			: [])
	]
});
const classic = {
	required_status_checks: null,
	enforce_admins: false,
	required_pull_request_reviews: { required_approving_review_count: 1 },
	restrictions: null
};

// Admins included, so the person's own merge shows whether the App's approval counted.
const strict = (over = {}) => ({
	...classic,
	enforce_admins: true,
	required_pull_request_reviews: { required_approving_review_count: 1, ...over }
});

const CASES = {
	A: { name: 'ruleset, App not on the bypass list', rules: ruleset([]) },
	B: { name: 'ruleset, App bypasses', rules: ruleset([bypass]) },
	C: { name: 'and a code owner review', rules: ruleset([bypass], { codeOwner: true }) },
	D: { name: 'and a check that never starts', rules: ruleset([bypass], { check: 'never-starts' }) },
	E: { name: 'branch protection, not a ruleset', protect: classic, noOwn: true },
	F: { name: 'App bypasses, pushes straight to main', rules: ruleset([bypass]), push: true },
	G: { name: 'App bypasses, head moved since checked', rules: ruleset([bypass]), moved: true },
	H: { name: 'branch protection, App approves', protect: strict(), approve: true },
	I: { name: 'and a code owner review', protect: strict({ require_code_owner_reviews: true }), approve: true },
	J: { name: 'and a check that never starts', protect: { ...strict(), required_status_checks: { strict: false, contexts: ['never-starts'] } }, approve: true },
	K: { name: 'App approves, Actions may not', protect: strict(), approve: true, noActions: true },
	L: { name: 'someone else pushes, then we look', protect: strict(), approve: true, theirs: 'before' },
	M: { name: 'someone else pushes after the approval', protect: strict(), approve: true, theirs: 'after' },
	N: { name: 'and the approval was dismissed first', protect: strict(), approve: true, theirs: 'after', dismiss: true }
};

async function reset() {
	await me('DELETE', '/branches/main/protection');
	for (const r of (await me('GET', '/rulesets')).body ?? []) await me('DELETE', `/rulesets/${r.id}`);
	await me('DELETE', '/git/refs/heads/projectmagic');
}

async function change(as, branch, n) {
	const f = must(await me('GET', `/contents/backlog.md?ref=${branch}`), 'read');
	const text = Buffer.from(f.content, 'base64').toString() + `\nCase ${n}, ${Date.now()}.\n`;
	return as('PUT', '/contents/backlog.md', {
		message: `Backlog: case ${n}`,
		content: Buffer.from(text).toString('base64'),
		sha: f.sha,
		branch
	});
}

async function run(n) {
	const c = CASES[n];
	await reset();
	const main = must(await me('GET', '/git/ref/heads/main'), 'main').object.sha;
	must(await me('POST', '/git/refs', { ref: 'refs/heads/projectmagic', sha: main }), 'branch');
	// As Project Magic would record it in edit_log.
	const ours = [must(await change(me, 'projectmagic', n), 'commit').commit.sha];
	const pr = must(
		await me('POST', '/pulls', { title: `Case ${n}`, head: 'projectmagic', base: 'main' }),
		'open'
	);
	if (c.protect) must(await me('PUT', '/branches/main/protection', c.protect), 'protect');
	if (c.rules) must(await me('POST', '/rulesets', c.rules), 'ruleset');
	must(
		await me('PUT', '/actions/permissions/workflow', {
			default_workflow_permissions: 'read',
			can_approve_pull_request_reviews: !c.noActions
		}),
		'actions setting'
	);
	await sleep(6000);

	const out = { case: n, name: c.name, pr: pr.number };
	if (c.push) {
		const r = await change(app, 'main', n);
		out.appPush = r.ok ? 'PUSHED' : r.message;
	} else {
		const merge = { merge_method: 'squash', sha: pr.head.sha };
		if (c.moved) must(await change(me, 'projectmagic', n), 'second commit');
		else if (!c.noOwn) {
			const own = await me('PUT', `/pulls/${pr.number}/merge`, merge);
			out.ownMerge = own.ok ? 'MERGED' : own.message;
		}
		await sleep(3000);
		if (c.theirs === 'before') must(await change(me, 'projectmagic', n), 'their commit');
		if (c.approve) {
			await sleep(3000);
			const pull = `/pulls/${pr.number}`;
			const answer = decide(
				must(await me('GET', pull), 'read'),
				must(await me('GET', `${pull}/files?per_page=100`), 'files'),
				must(await me('GET', `${pull}/commits?per_page=100`), 'commits'),
				{ paths: ['backlog.md'], ours }
			);
			out.decide = answer.ok ? 'ok' : answer.why;
		}
		if (c.approve && out.decide === 'ok') {
			const a = await app('POST', `/pulls/${pr.number}/reviews`, {
				event: 'APPROVE',
				commit_id: pr.head.sha
			});
			out.approval = a.ok ? a.body.state : a.message;
			if (c.dismiss) {
				const d = await app('PUT', `/pulls/${pr.number}/reviews/${a.body.id}/dismissals`, {
					message: 'Withdrawn.',
					event: 'DISMISS'
				});
				out.dismissal = d.ok ? d.body.state : d.message;
			}
			// Another person pushes to the branch, and merges what is there now.
			if (c.theirs === 'after')
				merge.sha = must(await change(me, 'projectmagic', n), 'their commit').commit.sha;
			await sleep(4000);
			const again = await me('PUT', `/pulls/${pr.number}/merge`, merge);
			out.ownMergeAfter = again.ok ? 'MERGED' : again.message;
		}
		if (!c.theirs) {
			const r = await app('PUT', `/pulls/${pr.number}/merge`, merge);
			out.appMerge = r.ok ? 'MERGED' : r.message;
		}
	}
	const after = must(await me('GET', `/pulls/${pr.number}`), 'after');
	console.log(JSON.stringify({ ...out, merged: after.merged, by: after.merged_by?.login ?? null }));
	if (!after.merged) await me('PATCH', `/pulls/${pr.number}`, { state: 'closed' });
}

try {
	for (const n of only.length ? only : Object.keys(CASES)) {
		try {
			await run(n);
		} catch (e) {
			console.log(JSON.stringify({ case: n, error: e.message }));
		}
	}
} finally {
	await reset();
}
