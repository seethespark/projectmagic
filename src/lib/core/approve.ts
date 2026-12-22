// May the App approve this pull request in place of a person (PM71, spec §10.2a)? These rules are all
// that stands in for the review GitHub asked for, so anything unexpected is a no.
import { problem, type Code, type ParamsOf, type Problem } from './problem.ts';
import { EDIT_BRANCH } from './branchref.ts';
import type { Config } from './config.ts';

export interface PullFacts {
	state: string;
	draft: boolean;
	changed_files: number;
	commits: number;
	head: { ref: string; sha: string; repo: { full_name: string } | null };
	base: { ref: string; repo: { full_name: string; default_branch: string } };
}

export type Decision = { ok: true } | { ok: false; why: Problem };

/** The files an edit may change without a review: the backlog, bugs, epics and plan, and never the
 * settings or the workflows, whatever the configuration calls them. */
export function reviewFreePaths(config: Config): string[] {
	return [...config.backlog, config.bugs, config.epics, config.progress].filter(
		(p): p is string => !!p && p !== '.projectmagic.yml' && !p.startsWith('.github/')
	);
}

/**
 * `paths` come from the configuration on the default branch, never the pull request's copy, which
 * could name any file. `ours` are the commits Project Magic recorded when it made them for a person.
 */
export function mayApprove(
	pr: PullFacts,
	files: { filename: string; status: string }[],
	commits: { sha: string }[],
	known: { paths: string[]; ours: string[] }
): Decision {
	const no = <C extends Code>(code: C, ...params: ParamsOf<C>): Decision => ({
		ok: false,
		why: problem(code, ...params)
	});
	if (pr.state !== 'open') return no('approve.not_open');
	if (pr.draft) return no('approve.draft');
	if (pr.head.ref !== EDIT_BRANCH) return no('approve.other_branch', { branch: EDIT_BRANCH });
	if (pr.head.repo?.full_name !== pr.base.repo.full_name) return no('approve.fork');
	if (pr.base.ref !== pr.base.repo.default_branch) return no('approve.other_base');
	if (!files.length) return no('approve.no_files');
	// GitHub stops listing at a limit, so a short list must not pass as the whole of it.
	if (files.length !== pr.changed_files) return no('approve.files_incomplete');
	for (const f of files) {
		if (!known.paths.includes(f.filename))
			return no('approve.file_needs_person', { path: f.filename });
		// An edit never removes or renames a file.
		if (f.status !== 'modified' && f.status !== 'added')
			return no('approve.file_status', { path: f.filename, status: f.status });
	}
	// Every commit, not only the last: the next edit goes on top of whatever is on the branch.
	if (!commits.length) return no('approve.no_commits');
	if (commits.length !== pr.commits) return no('approve.commits_incomplete');
	if (!commits.some((c) => c.sha === pr.head.sha)) return no('approve.branch_moved');
	const other = commits.find((c) => !known.ours.includes(c.sha));
	if (other) return no('approve.other_commit', { sha: other.sha.slice(0, 7) });
	return { ok: true };
}

/** Whether GitHub refused a merge for want of a review, which is all an approval can answer. Not
 * "Head branch was modified. Review and try the merge again.", nor the same of the base. */
export const wantsReview = (message: string): boolean =>
	!/\bwas modified\b/i.test(message) && /\breview|\bapprov/i.test(message);
