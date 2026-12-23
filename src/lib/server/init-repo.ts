// Setting up a new repository (PM33). When the App first sees a repository, its backlog, bugs
// backlog and `.projectmagic.yml` are added if missing, by a PR from the `projectmagic` branch that
// is merged at once. This is done as the App, since no person is acting. No SvelteKit imports.
import { EDIT_BRANCH } from '#lib/core/branchref.ts';
import { AGENT_MARKER, importsAgents, SCAFFOLD_PR_TITLE, scaffold } from '#lib/core/scaffold.ts';
import type { GitHubClient } from './github-client.ts';

export interface NewRepo {
	owner: string;
	repo: string;
	defaultBranch: string;
	/** The team's plan reads Backlog.md folders (PM42). */
	taskFolders?: boolean;
}

/** `done`: nothing more to do, whether or not anything was added. `deferred`: try again on the next
 * sync, because the repository is empty or its `projectmagic` branch is in use. */
export type InitResult = 'done' | 'deferred';

const enc = encodeURIComponent;
const ok = (status: number) => status >= 200 && status < 300;

/** An empty repository has no commit to branch from, so there is no PR to open: the files are
 * committed straight to the default branch, which the first one creates. The App is the only one
 * acting, and there is nothing yet to review or protect. */
async function commitToEmpty(gh: GitHubClient, r: NewRepo): Promise<InitResult> {
	const repo = `/repos/${enc(r.owner)}/${enc(r.repo)}`;
	let first = true;
	for (const f of scaffold(r.repo, r.defaultBranch, [])) {
		const put = await gh.send('PUT', `${repo}/contents/${f.path.split('/').map(enc).join('/')}`, {
			message: `Add ${f.path}`,
			content: Buffer.from(f.content, 'utf8').toString('base64'),
			// The first file makes the branch, so it names none; GitHub uses the repository's default.
			...(first ? {} : { branch: r.defaultBranch })
		});
		// Tried again on the next sync, which then sees the files already made.
		if (!ok(put.status)) return 'deferred';
		first = false;
	}
	return 'done';
}

/** Whether the root holds a Backlog.md task folder, or null when GitHub won't say. */
async function taskFolderIn(
	gh: GitHubClient,
	r: NewRepo,
	root: { name: string; type: string }[]
): Promise<boolean | null> {
	// The configuration can put the folder anywhere, so it is enough on its own.
	if (root.some((e) => e.type === 'file' && e.name === 'backlog.config.yml')) return true;
	for (const dir of root.filter((e) => e.type === 'dir' && /^\.?backlog$/.test(e.name))) {
		const inside = await gh.send<{ name: string; type: string }[]>(
			'GET',
			`/repos/${enc(r.owner)}/${enc(r.repo)}/contents/${enc(dir.name)}?ref=${enc(r.defaultBranch)}`
		);
		if (!ok(inside.status)) return null;
		// Git keeps no empty folder, so before the first task there is only the configuration.
		const theirs = (e: { name: string; type: string }) =>
			e.type === 'dir' ? e.name === 'tasks' || e.name === 'completed' : e.name === 'config.yml';
		if (inside.body.some(theirs)) return true;
	}
	return false;
}

export async function initialiseRepo(gh: GitHubClient, r: NewRepo): Promise<InitResult> {
	const repo = `/repos/${enc(r.owner)}/${enc(r.repo)}`;

	// An empty repository answers 404 "This repository is empty" here.
	const root = await gh.send<{ name: string; type: string }[]>(
		'GET',
		`${repo}/contents?ref=${enc(r.defaultBranch)}`
	);
	if (!ok(root.status)) {
		const empty =
			root.status === 404 &&
			/empty/i.test((root.body as unknown as { message?: string } | null)?.message ?? '');
		return empty ? commitToEmpty(gh, r) : 'deferred';
	}
	const taskFolder = r.taskFolders ? await taskFolderIn(gh, r, root.body) : false;
	if (taskFolder === null) return 'deferred';
	let files = scaffold(
		r.repo,
		r.defaultBranch,
		root.body.filter((e) => e.type === 'file').map((e) => e.name),
		{ taskFolder }
	);
	// An agent file that exists gets the section added to its end, unless it has it already, itself or
	// by importing the AGENTS.md beside it (BUG22).
	const hasAgents = files.some((f) => f.path === 'AGENTS.md' && f.append);
	const appended = new Map<string, string>();
	for (const f of files.filter((f) => f.append)) {
		const cur = await gh.send<{ sha: string; content: string }>(
			'GET',
			`${repo}/contents/${enc(f.path)}?ref=${enc(r.defaultBranch)}`
		);
		if (!ok(cur.status)) return 'deferred';
		const text = Buffer.from(cur.body.content, 'base64').toString('utf8');
		const imported = f.path === 'CLAUDE.md' && hasAgents && importsAgents(text);
		if (imported || text.includes(AGENT_MARKER)) files = files.filter((x) => x !== f);
		else {
			appended.set(f.path, cur.body.sha);
			f.content = text + (text.endsWith('\n') ? '\n' : '\n\n') + f.content;
		}
	}
	if (!files.length) return 'done';

	const main = await gh.send<{ object: { sha: string } }>(
		'GET',
		`${repo}/git/ref/heads/${enc(r.defaultBranch)}`
	);
	if (!ok(main.status)) return 'deferred';
	// If the branch exists, someone's edits are on it. Leave it alone and come back.
	const made = await gh.send('POST', `${repo}/git/refs`, {
		ref: `refs/heads/${EDIT_BRANCH}`,
		sha: main.body.object.sha
	});
	if (!ok(made.status)) return 'deferred';

	for (const f of files) {
		const put = await gh.send('PUT', `${repo}/contents/${f.path.split('/').map(enc).join('/')}`, {
			message: `${appended.has(f.path) ? 'Update' : 'Add'} ${f.path}`,
			content: Buffer.from(f.content, 'utf8').toString('base64'),
			branch: EDIT_BRANCH,
			...(appended.has(f.path) ? { sha: appended.get(f.path) } : {})
		});
		if (!ok(put.status)) {
			await gh.send('DELETE', `${repo}/git/refs/heads/${EDIT_BRANCH}`);
			return 'deferred';
		}
	}

	const pr = await gh.send<{ number: number }>('POST', `${repo}/pulls`, {
		title: SCAFFOLD_PR_TITLE,
		head: EDIT_BRANCH,
		base: r.defaultBranch,
		body: `Project Magic added or updated ${files.map((f) => `\`${f.path}\``).join(', ')} to this repository.`
	});
	if (!ok(pr.status)) return 'deferred';
	const merged = await gh.send('PUT', `${repo}/pulls/${pr.body.number}/merge`, {
		merge_method: 'squash',
		commit_title: `${SCAFFOLD_PR_TITLE} (#${pr.body.number})`,
		commit_message: ''
	});
	// A refused merge (branch protection, say) leaves the PR open for a person; it is not retried.
	if (ok(merged.status)) await gh.send('DELETE', `${repo}/git/refs/heads/${EDIT_BRANCH}`);
	return 'done';
}
