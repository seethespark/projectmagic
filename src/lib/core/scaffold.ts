// The files a new repository starts with (PM33): an empty backlog, an empty bugs backlog and a
// `.projectmagic.yml` of commented-out defaults. Pure, so the server only has to commit them.
import { defaults } from './config.ts';

export const SCAFFOLD_PR_TITLE = 'Set up Project Magic';

const DOCS = 'https://github.com/seethespark/projectmagic/blob/main';
/** Text in an agent file that says it already has the section, so it is not added twice. */
export const AGENT_MARKER = '## Project Magic';

/** A phrase of the section's own, to tell it from one a team wrote. */
export const TRACKED_BY = 'This repository is tracked by [Project Magic]';

/** Whether a `CLAUDE.md` imports `AGENTS.md` on a line of its own, and so already has its section (BUG22). */
export const importsAgents = (claude: string): boolean =>
	/^@(?:\.\/)?AGENTS\.md[ \t]*\r?$/m.test(claude);

/** The section for `AGENTS.md` and `CLAUDE.md`: enough for an agent to use Project Magic without
 * reading anything else, and a link to the full conventions. */
export function agentSection(prefix: string): string {
	return `${AGENT_MARKER}

This repository is tracked by [Project Magic](https://www.projectmagic.work). It reads \`backlog.md\`
(work to do), \`bugs.md\` (bugs, same format), \`.projectmagic.yml\` (settings, all optional), branches
and pull requests to show the project's state. Keep to these conventions so it reads them correctly.
The full version is [specs/conventions.md](${DOCS}/specs/conventions.md); the settings are in
[spec.md §4](${DOCS}/spec.md).

- **An item is a \`###\` heading starting with a unique id**, such as \`### ${prefix}12 Invoices as PDF\`.
  Never reuse an id, even after the item ships. Bugs use the id prefix in \`bug_prefix\`.
- **The line under the heading is the meta line**: \`**Status:** todo · **Size:** S\`, with more
  \`**Key:** value\` pairs joined by \` · \`. Status is \`todo\`, \`in progress\`, \`blocked\`, \`in review\`,
  \`built\` (merged, waiting on a person's check) or \`done\`. \`**Waiting:**\` says what a blocked or
  built item waits on. Keep the meta line current.
- **\`**For:**\` says who an item is for**: \`person\`, \`person.<github-login>\`, \`agent\` or
  \`agent.<maker>.<family>\` (Claude Opus is \`agent.claude.opus\`). Work only on items for you, for a
  path above you, or for no one.
- **\`<repo>:<id>\` points at another repository's item** in the same Project Magic tenant (the repo
  as in \`/p/<repo>\`): \`Epic: person-service:EP1\` joins that repository's epic, \`Waiting: plinth:PL4\`
  waits on that item (shown blocked until it is done), and \`Backlog: plinth:PL4\` in a PR body names
  it.
- **Project Magic edits \`backlog.md\` and \`bugs.md\` on the main branch**, as people use it, so your
  branch's copy goes stale. Before you read the backlog to pick an item, or change any item
  (status, meta line, new item), run \`git fetch\` and merge \`origin/main\` into your branch, and do
  it again before you push or open a PR. Change only the items you work on, so the merge is clean.
- **To start an item**, set \`Status: in progress\` and \`**Branch:**\` in your first commit, and push
  the branch straight away. Name branches \`<type>/<id>-<slug>\` (\`feat\`, \`fix\`, \`spike\`, \`spec\`,
  \`chore\` or \`docs\`), such as \`feat/${prefix.toLowerCase()}12-invoices-pdf\`.
- **Every PR body includes \`Backlog: <ids>\`.** A PR that fixes a bug also says \`Bug: production\`,
  \`Bug: preview\` or \`Bug: development\`.
- **A person's comment for you is in the item**, under \`#### Comments\`, and the item has
  \`**Comment:** <date>\` (it is also posted on the item's open PR). Read the comments before you go
  on with the item, act on them, then remove \`Comment:\`. To reply, add a paragraph under
  \`#### Comments\` starting \`**agent.<maker>.<family>, <date>:**\`, set \`**Reply:** <date>\`, and
  set \`**For:**\` to the person whose comment you answer; the person removes \`Reply:\` once they
  have read it.
- **Remove an item from the backlog when it ships.** Its completion is read from git history.
- **Never use the branch name \`projectmagic\`.** It is reserved for Project Magic's own edits.
`;
}
/** The ID prefix for a repository: its words' initials (`furniture-magic` is `FM`), or the first
 * two letters of a single word (`orchard` is `OR`). One to four capital letters, as
 * `new_id_prefix` requires. */
export function idPrefix(repo: string): string {
	const words = repo
		.replace(/([a-z0-9])([A-Z])/g, '$1 $2')
		.split(/[^A-Za-z0-9]+/)
		.filter((w) => /^[A-Za-z]/.test(w));
	const letters =
		words.length > 1 ? words.map((w) => w[0]).join('') : (words[0]?.slice(0, 2) ?? '');
	return letters.toUpperCase().slice(0, 4) || 'IT';
}

const HOW_TO = `Items are \`###\` headings that start with a unique id, with a meta line under the heading:

    ### {{PREFIX}}1 A first item
    **Status:** todo · **Size:** S

Status is \`todo\`, \`in progress\`, \`blocked\`, \`in review\`, \`built\` or \`done\`. Add items here, or
with **Add** in Project Magic. The conventions are in Project Magic's \`specs/conventions.md\`.`;

/** Whether a backlog's preamble is only the text it started with, which is for agents and people
 * reading the file, and says nothing about the project (PM79). */
export function isStarterPreamble(preamble: string): boolean {
	const prefix = preamble.match(/^ {4}### ([A-Z]+)1 A first item$/m)?.[1];
	const text = preamble.replace(/^\s*# Backlog\s*\n/, '').trim();
	return !!prefix && text === HOW_TO.replaceAll('{{PREFIX}}', prefix);
}

/** What to give a coding agent to fill an empty backlog (PM79). */
export const firstItemPrompt = (): string =>
	'Read this repository and find the work that is still to do, from its notes, TODO comments and ' +
	"open issues, and anything already in the project's backlog file. Write it up as items in that " +
	'file, the most important first, and open a pull request. The format is described in ' +
	`${DOCS}/specs/conventions.md`;

export function backlogTemplate(prefix: string): string {
	return `# Backlog\n\n${HOW_TO.replaceAll('{{PREFIX}}', prefix)}\n`;
}

export function bugsTemplate(bugPrefix: string): string {
	return `# Bugs\n\nBugs found in this project, in the same format as \`backlog.md\`. Give each a \`${bugPrefix}\` id and \`**Type:** bug\`:\n\n    ### ${bugPrefix}1 What is broken\n    **Status:** todo · **Type:** bug · **Found:** production · **Raised:** 2026-01-01 09:00\n`;
}

/** Every key commented out at its default, except the ID prefix, which is the one thing a new
 * repository has no way to infer. */
export function configTemplate(repo: string, defaultBranch: string, agents = true): string {
	const d = defaults({ name: repo, defaultBranch });
	return [
		'# Read by Project Magic (https://www.projectmagic.work). Every key is optional; the defaults',
		'# are shown commented out.',
		'#',
		'# Documentation:',
		`#   Settings, every key:      ${DOCS}/spec.md (section 4)`,
		`#   Backlog and branch rules: ${DOCS}/specs/conventions.md`,
		...(agents
			? ['#   Agents: the rules above are also in AGENTS.md and CLAUDE.md, under "Project Magic".']
			: []),
		'#',
		`# name: ${d.name}`,
		`# backlog: ${d.backlog[0]}`,
		`# progress: ${d.progress}`,
		`# bugs: ${d.bugs}`,
		`# bug_prefix: ${d.bugPrefix}`,
		`# epics: ${d.epics}`,
		'# docs:',
		...d.docs.map((p) => `#   - ${p}`),
		`# main: ${d.main}`,
		`# active_branch_days: ${d.activeBranchDays}`,
		`# stall_hours: ${d.stallHours}`,
		`# auto_merge: ${d.autoMerge}`,
		`# batch_edits: ${d.batchEdits}`,
		`# inference: ${d.inference}`,
		`# accept: ${d.accept}`,
		`# accept_approval: ${d.acceptApproval}`,
		`# accept_auto: ${d.acceptAuto}`,
		'',
		'# The prefix suggested for a new item, such as PM12. Change it, or remove the line to take',
		'# the prefix from the ids already in the backlog.',
		`new_id_prefix: ${idPrefix(repo)}`,
		''
	].join('\n');
}

export interface ScaffoldFile {
	path: string;
	content: string;
	/** `content` is added to the end of the file that is there, not written as a new one. */
	append?: boolean;
}

/** What to add to a repository whose root has the files `existing` (names compared as written).
 * A repository that already has a backlog gets no backlog or bugs file; one without gets both.
 * Existing files are not changed, except that the Project Magic section is added to the end of
 * `AGENTS.md` and `CLAUDE.md` where they exist (the caller skips one that has it already, and a
 * `CLAUDE.md` that imports `AGENTS.md`).
 *
 * One whose tasks are in a Backlog.md folder gets the configuration alone: its work and its agents'
 * rules are already elsewhere (PM42). */
export function scaffold(
	repo: string,
	defaultBranch: string,
	existing: string[],
	{ taskFolder = false } = {}
): ScaffoldFile[] {
	const has = (p: string) => existing.includes(p);
	const out: ScaffoldFile[] = [];
	const hasBacklog = taskFolder || has('backlog.md') || has('BACKLOG.md');
	const prefix = idPrefix(repo);
	if (!hasBacklog) out.push({ path: 'backlog.md', content: backlogTemplate(prefix) });
	if (!hasBacklog && !has('bugs.md'))
		out.push({
			path: 'bugs.md',
			content: bugsTemplate(defaults({ name: repo, defaultBranch }).bugPrefix)
		});
	if (!has('.projectmagic.yml') && !has('.projectmagic.yaml'))
		out.push({
			path: '.projectmagic.yml',
			content: configTemplate(repo, defaultBranch, !taskFolder)
		});
	if (taskFolder) return out;
	// Agents read AGENTS.md, and Claude Code reads CLAUDE.md, so each is written or added to; a
	// CLAUDE.md created next to an AGENTS.md just imports it.
	const section = agentSection(prefix);
	const agents = has('AGENTS.md');
	const claude = has('CLAUDE.md');
	if (agents) out.push({ path: 'AGENTS.md', content: section, append: true });
	else if (!claude) out.push({ path: 'AGENTS.md', content: `# Agents\n\n${section}` });
	if (claude) out.push({ path: 'CLAUDE.md', content: section, append: true });
	else out.push({ path: 'CLAUDE.md', content: '@AGENTS.md\n' });
	return out;
}
