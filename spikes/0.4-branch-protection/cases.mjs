// Spike 0.4 (PM71): runs the cases in RESULT.md against a scratch repository, as the gh user.
// It changes that repository's protection, so it refuses any name that doesn't end in -test.
//   node cases.mjs <owner>/<repo>-test [case numbers]
import { execFileSync } from 'node:child_process';

const [repo, ...only] = process.argv.slice(2);
if (!repo?.endsWith('-test')) throw new Error('Give a scratch repository whose name ends in -test');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function gh(method, path, body) {
	try {
		const out = execFileSync(
			'gh',
			['api', '-X', method, `repos/${repo}${path}`, ...(body ? ['--input', '-'] : [])],
			{ input: body ? JSON.stringify(body) : undefined, encoding: 'utf8', stdio: 'pipe' }
		);
		return { ok: true, body: out ? JSON.parse(out) : null };
	} catch (e) {
		let message = String(e.stderr).trim();
		try {
			message = JSON.parse(e.stdout).message;
		} catch {
			/* keep stderr */
		}
		return { ok: false, message };
	}
}
const must = (r, what) => {
	if (!r.ok) throw new Error(`${what}: ${r.message}`);
	return r.body;
};

const reviews = (over = {}) => ({
	required_status_checks: null,
	enforce_admins: true,
	required_pull_request_reviews: { required_approving_review_count: 1, ...over },
	restrictions: null
});
const checks = (...contexts) => ({
	...reviews(),
	required_status_checks: { strict: false, contexts }
});
const ruleset = (bypass_actors = []) => ({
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
				require_code_owner_review: false,
				require_last_push_approval: false,
				required_review_thread_resolution: false
			}
		}
	]
});
// 5 is the repository's admin role. GitHub Actions itself is refused as a bypass actor: "must be part
// of the ruleset source or owner organization".
const admins = { actor_id: 5, actor_type: 'RepositoryRole', bypass_mode: 'pull_request' };

const CASES = {
	1: { name: 'no protection' },
	2: { name: 'one review, branch protection', protect: reviews() },
	3: { name: 'one review, ruleset', rules: ruleset() },
	4: { name: 'one review, Actions may not approve', protect: reviews(), noApprove: true },
	5: { name: 'code owner review', protect: reviews({ require_code_owner_reviews: true }) },
	6: { name: 'required check that skips by if', protect: checks('tests') },
	7: { name: 'required check that never starts', protect: checks('never-starts') },
	8: { name: 'ruleset, admins bypass, own merge', rules: ruleset([admins]), noSend: true },
	9: { name: 'AGENTS.md changed too', protect: reviews(), also: 'AGENTS.md' }
};

function reset() {
	gh('DELETE', '/branches/main/protection');
	for (const r of gh('GET', '/rulesets').body ?? []) gh('DELETE', `/rulesets/${r.id}`);
	gh('DELETE', '/git/refs/heads/projectmagic');
	must(
		gh('PUT', '/actions/permissions/workflow', {
			default_workflow_permissions: 'read',
			can_approve_pull_request_reviews: true
		}),
		'allow approvals'
	);
}

function change(path, n) {
	const f = must(gh('GET', `/contents/${path}?ref=projectmagic`), 'read');
	const text = Buffer.from(f.content, 'base64').toString() + `\nCase ${n}, ${Date.now()}.\n`;
	return must(
		gh('PUT', `/contents/${path}`, {
			message: `Backlog: case ${n}`,
			content: Buffer.from(text).toString('base64'),
			sha: f.sha,
			branch: 'projectmagic'
		}),
		'commit'
	).commit.sha;
}

async function run(n) {
	const c = CASES[n];
	reset();
	if (c.noApprove)
		must(
			gh('PUT', '/actions/permissions/workflow', {
				default_workflow_permissions: 'read',
				can_approve_pull_request_reviews: false
			}),
			'forbid approvals'
		);
	if (c.protect) must(gh('PUT', '/branches/main/protection', c.protect), 'protect');
	if (c.rules) must(gh('POST', '/rulesets', c.rules), 'ruleset');

	const main = must(gh('GET', '/git/ref/heads/main'), 'main').object.sha;
	must(gh('POST', '/git/refs', { ref: 'refs/heads/projectmagic', sha: main }), 'branch');
	const ours = [change('backlog.md', n)];
	if (c.also) ours.push(change(c.also, n));
	const pr = must(
		gh('POST', '/pulls', { title: `Case ${n}`, head: 'projectmagic', base: 'main' }),
		'open'
	);
	// The control: the author's own merge, which is what Project Magic does today.
	let own = { ok: false, message: 'not tried' };
	for (let i = 0; i < 5 && (c.protect || c.rules); i++) {
		await sleep(3000);
		own = gh('PUT', `/pulls/${pr.number}/merge`, { merge_method: 'squash' });
		if (own.ok || !/Base branch was modified/.test(own.message)) break;
	}
	const sent = new Date(Date.now() - 2000).toISOString();
	if (!c.noSend)
		must(
			gh('POST', '/dispatches', {
				event_type: 'projectmagic-edits',
				client_payload: { pr: pr.number, ours: ours.join(',') }
			}),
			'send the event'
		);

	let wf;
	for (let i = 0; i < 40 && !c.noSend && wf?.status !== 'completed'; i++) {
		await sleep(4000);
		wf = must(gh('GET', '/actions/workflows/projectmagic-merge.yml/runs?per_page=10'), 'runs')
			.workflow_runs.filter((r) => r.created_at >= sent)
			.at(0);
	}
	await sleep(2000);
	const after = must(gh('GET', `/pulls/${pr.number}`), 'after');
	let log = '';
	try {
		log = execFileSync('gh', ['run', 'view', String(wf.id), '-R', repo, '--log'], {
			encoding: 'utf8',
			stdio: 'pipe'
		});
	} catch {
		log = '(no log)';
	}
	const said = log
		.split('\n')
		.map((l) => l.split('\t').at(-1).replace(/^\S+Z /, ''))
		.filter((l) => /^(Left for|Merged #|approve:|merge:|dismiss:|read the|list the)/.test(l))
		.join(' | ');
	const revs = must(gh('GET', `/pulls/${pr.number}/reviews`), 'reviews');
	console.log(
		JSON.stringify({
			case: Number(n),
			name: c.name,
			pr: pr.number,
			ownMerge: own.ok ? 'MERGED' : own.message,
			workflow: c.noSend ? 'not sent' : (wf?.conclusion ?? 'never finished'),
			said,
			reviews: revs.map((r) => `${r.user.login} ${r.state}`),
			merged: after.merged,
			mergedBy: after.merged_by?.login ?? null,
			mergeState: after.mergeable_state
		})
	);
	if (!after.merged) gh('PATCH', `/pulls/${pr.number}`, { state: 'closed' });
}

try {
	for (const n of only.length ? only : Object.keys(CASES)) {
		try {
			await run(n);
		} catch (e) {
			console.log(JSON.stringify({ case: Number(n), error: e.message }));
		}
	}
} finally {
	reset();
}
