// Spike 0.4 (PM71): the action's steps. Runs in the workflow, from the default branch's copy.
// Env: GITHUB_TOKEN, GITHUB_REPOSITORY, PR, PATHS and OURS (comma-separated), APPROVE (yes or no).
// OURS comes with the event, and anyone who can push can send one, so here it guards against mistakes
// and not people. In Project Magic it comes from its own record, `edit_log.commit_oid`.
import { decide } from './decide.mjs';

const { GITHUB_TOKEN, GITHUB_REPOSITORY: repo, PR, PATHS, OURS, APPROVE = 'yes' } = process.env;
async function gh(method, path, body) {
	const res = await fetch(`https://api.github.com/repos/${repo}${path}`, {
		method,
		headers: {
			authorization: `Bearer ${GITHUB_TOKEN}`,
			accept: 'application/vnd.github+json',
			'x-github-api-version': '2022-11-28'
		},
		body: body && JSON.stringify(body)
	});
	return { status: res.status, body: await res.json().catch(() => null) };
}
const must = (r, what) => {
	if (r.status < 300) return r.body;
	console.error(`${what}: ${r.status} ${r.body?.message}`);
	process.exit(1);
};

// The number comes with the event, so it is checked before it goes into an address.
if (!/^[1-9][0-9]*$/.test(PR ?? '')) {
	console.error('No pull request number was sent.');
	process.exit(1);
}

// The head is read before the files, and the merge names it: a push in between is refused by GitHub.
const pr = must(await gh('GET', `/pulls/${PR}`), 'read the pull request');
const files = [];
for (let page = 1; page <= 30; page++) {
	const got = must(await gh('GET', `/pulls/${PR}/files?per_page=100&page=${page}`), 'list the files');
	files.push(...got);
	if (got.length < 100) break;
}
const commits = must(await gh('GET', `/pulls/${PR}/commits?per_page=100`), 'list the commits');
const list = (s) => (s ?? '').split(',').map((p) => p.trim()).filter(Boolean);
const answer = decide(pr, files, commits, { paths: list(PATHS), ours: list(OURS) });
if (!answer.ok) {
	console.log(`Left for a person: ${answer.why}.`);
	process.exit(0);
}
let review = null;
if (APPROVE === 'yes')
	review = must(
		await gh('POST', `/pulls/${PR}/reviews`, {
			event: 'APPROVE',
			commit_id: pr.head.sha,
			body: 'Changes only Project Magic’s files.'
		}),
		'approve'
	);
const merged = await gh('PUT', `/pulls/${PR}/merge`, { merge_method: 'squash', sha: pr.head.sha });
// An approval left behind would count towards whatever is pushed next. DELETE is only for a review that
// hasn't been submitted; a submitted one is dismissed.
if (merged.status >= 300 && review) {
	const gone = await gh('PUT', `/pulls/${PR}/reviews/${review.id}/dismissals`, {
		message: 'GitHub refused the merge, so this approval is withdrawn.',
		event: 'DISMISS'
	});
	console.log(`dismiss: ${gone.status} ${gone.body?.state ?? gone.body?.message}`);
}
must(merged, 'merge');
console.log(`Merged #${PR}.`);
