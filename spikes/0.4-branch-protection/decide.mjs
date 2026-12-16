// Spike 0.4 (PM71): may this pull request be approved and merged without a person?
// Pure, so every rule can be tested without GitHub. Anything unexpected is a no.

export const DEFAULT_PATHS = ['backlog.md', 'bugs.md', 'epics.md', 'PROGRESS.md'];

/**
 * @param {{state: string, draft: boolean, changed_files: number, head: {ref: string, repo: {full_name: string} | null},
 *   base: {ref: string, repo: {full_name: string, default_branch: string}}}} pr
 * @param {{filename: string, status: string}[]} files
 * @param {string[]} paths the files an edit may change, from the workflow on the default branch
 * @returns {{ok: true} | {ok: false, why: string}}
 */
export function decide(pr, files, paths = DEFAULT_PATHS) {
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
	return { ok: true };
}
