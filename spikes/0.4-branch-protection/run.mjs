// Spike 0.4 (PM71): the action's steps. Runs in the workflow, from the default branch's copy.
// Env: GITHUB_TOKEN, GITHUB_REPOSITORY, PR, PATHS (optional, comma-separated), APPROVE (yes or no).
import { decide, DEFAULT_PATHS } from './decide.mjs';

const { GITHUB_TOKEN, GITHUB_REPOSITORY: repo, PR, PATHS, APPROVE = 'yes' } = process.env;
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
const answer = decide(pr, files, PATHS ? PATHS.split(',').map((p) => p.trim()) : DEFAULT_PATHS);
if (!answer.ok) {
	console.log(`Left for a person: ${answer.why}.`);
	process.exit(0);
}
if (APPROVE === 'yes')
	must(
		await gh('POST', `/pulls/${PR}/reviews`, {
			event: 'APPROVE',
			commit_id: pr.head.sha,
			body: 'Changes only Project Magic’s files.'
		}),
		'approve'
	);
must(await gh('PUT', `/pulls/${PR}/merge`, { merge_method: 'squash', sha: pr.head.sha }), 'merge');
console.log(`Merged #${PR}.`);
