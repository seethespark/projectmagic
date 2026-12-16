// Spike 0.4 (PM71): may this pull request be approved and merged without a person?
// Pure, so every rule can be tested without GitHub. Anything unexpected is a no.

/**
 * @param {{state: string, draft: boolean, changed_files: number, commits: number, head: {ref: string, repo: {full_name: string} | null},
 *   base: {ref: string, repo: {full_name: string, default_branch: string}}}} pr
 * @param {{filename: string, status: string}[]} files
 * @param {{sha: string}[]} commits every commit on the pull request
 * @param {{paths: string[], ours: string[]}} known `paths`: the project's backlog, bugs, epics and plan
 *   files, from `.projectmagic.yml` on the default branch, never the pull request's copy, which could
 *   name any file. `ours`: the commits Project Magic recorded when it wrote them.
 * @returns {{ok: true} | {ok: false, why: string}}
 */
export function decide(pr, files, commits, { paths, ours }) {
	const no = (why) => ({ ok: false, why });
	if (pr.state !== 'open') return no('the pull request is not open');
	if (pr.draft) return no('the pull request is a draft');
	if (pr.head.ref !== 'projectmagic') return no('the branch is not projectmagic');
	if (pr.head.repo?.full_name !== pr.base.repo.full_name) return no('the branch is in a fork');
	if (pr.base.ref !== pr.base.repo.default_branch) return no('it is not into the default branch');
	if (!files.length) return no('it changes no files');
	// GitHub lists at most 3,000 files, so a short list must not pass as the whole of it.
	if (files.length !== pr.changed_files) return no('the list of changed files is incomplete');
	for (const f of files) {
		if (!paths.includes(f.filename)) return no(`${f.filename} needs a review`);
		// Not removed or renamed: an edit never does either.
		if (f.status !== 'modified' && f.status !== 'added') return no(`${f.filename} was ${f.status}`);
	}
	// Every commit, not only the head: the next edit goes on top of whatever is on the branch, so
	// someone else's commit can sit under one of ours.
	if (!commits.length) return no('it has no commits');
	if (commits.length !== pr.commits) return no('the list of commits is incomplete');
	if (commits.at(-1).sha !== pr.head.sha) return no('the branch has moved');
	const other = commits.find((c) => !ours.includes(c.sha));
	if (other) return no(`${other.sha.slice(0, 7)} was not written by Project Magic`);
	return { ok: true };
}
