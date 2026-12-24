// Raising an item from Slack (PM69): a shortcut, or a message's menu, opens a form; the item is
// committed as the person, by the Board's path (the GitHub App for someone with no GitHub account,
// PM70), to the bugs file for a bug or else the backlog's Triage section, and a direct message links
// to it. Only projects the person may edit now, in teams that connected the workspace, are offered.
import { logged } from './communication-log.ts';
import { TOKEN_ENCRYPTION_KEY } from '$app/env/private';
import { can } from '#lib/core/access.ts';
import { formatId } from '#lib/core/ids.ts';
import { bugsPosition } from '#lib/core/bugs.ts';
import { writtenName } from '#lib/core/by-email.ts';
import type { TypeValue } from '#lib/core/meta.ts';
import { raisedItem } from '#lib/core/raise.ts';
import { noticeView, raiseView } from '#lib/core/slack.ts';
import { suggestId, type Op } from '#lib/core/splice.ts';
import { decrypt } from './crypto.ts';
import { db } from './db.ts';
import { edits } from './edits.ts';
import { loadProjectState } from './project-state.ts';
import { allProjects } from './projects.ts';
import { failure, mayAct, told } from './slack-actions.ts';
import { slackApi } from './slack.ts';
import { tenantsOf } from './tenants.ts';
import { membershipsOf, userById } from './users.ts';
import { m, sayCode } from '#lib/text.ts';
import { addTask } from './task-edits.ts';

/** The projects a person may raise an item in now, from this workspace. */
export async function raisable(userId: string, team: string) {
	const [user, tenants, memberships] = await Promise.all([
		userById(userId),
		tenantsOf(userId),
		membershipsOf(userId)
	]);
	const connected = new Set(
		(
			await db()<{ tenant_id: string }[]>`
				select tenant_id from slack_installation
				where slack_team_id = ${team} and deleted_at is null`
		).map((r) => String(r.tenant_id))
	);
	const teams = tenants.filter((t) => connected.has(t.id));
	const out: { value: string; label: string }[] = [];
	for (const tenant of teams)
		for (const project of await allProjects(tenant.id))
			if (can(user, 'edit', { tenant, project, memberships }))
				out.push({
					value: formatId('project', project.id),
					label: teams.length > 1 ? `${tenant.name}: ${project.name}` : project.name
				});
	return out.sort((a, b) => a.label.localeCompare(b.label));
}

/** The workspace's token, or null when no team here connects it. */
export async function botToken(team: string): Promise<string | null> {
	const [r] = await db()<{ bot_token_enc: string }[]>`
		select bot_token_enc from slack_installation
		where slack_team_id = ${team} and deleted_at is null limit 1`;
	return r ? decrypt(r.bot_token_enc, TOKEN_ENCRYPTION_KEY) : null;
}

/**
 * Opens the form, then fills it in, or says why it can't. Slack's trigger lasts three seconds, so it is spent
 * at once on a form that says to wait (BUG26), whatever finding the person and their projects takes.
 */
export async function openRaise(
	team: string,
	token: Promise<string | null>,
	triggerId: string,
	who: () => Promise<string | null>,
	from?: { text: string; channel: string; ts: string }
): Promise<void> {
	const bot = await token;
	if (!bot)
		throw new Error(
			`No team here connects the Slack workspace ${team}. A team admin chooses Connect Slack in the team's Settings.`
		);
	const title = m.slack_raise_title();
	const { view } = await slackApi<{ view: { id: string } }>(
		'views.open',
		{ trigger_id: triggerId, view: noticeView(title, m.slack_one_moment()) },
		bot
	);
	const show = (next: unknown) => slackApi('views.update', { view_id: view.id, view: next }, bot);
	try {
		const person = await who();
		if (!person) return void (await show(noticeView(title, sayCode('slack.not_linked'))));
		const [projects, link] = await Promise.all([
			raisable(person, team),
			from
				? slackApi<{ permalink: string }>(
						'chat.getPermalink',
						{ channel: from.channel, message_ts: from.ts },
						bot
					).then(
						(r) => r.permalink,
						() => null
					)
				: null
		]);
		if (!projects.length) return void (await show(noticeView(title, sayCode('slack.no_projects'))));
		await show(raiseView(projects, from?.text ?? '', JSON.stringify({ link })));
	} catch (e) {
		await show(noticeView(title, sayCode('slack.try_again'))).catch(() => {});
		throw e;
	}
}

export async function raiseFromSlack(
	userId: string,
	team: string,
	r: { project: string; type: TypeValue; title: string; detail: string; link: string | null },
	origin: string,
	now = new Date()
): Promise<string> {
	const may = await mayAct(userId, r.project, 'edit');
	if (!may.ok) return may.text;
	// Only a project whose team still connects this workspace, as the form offered.
	const [connected] = await db()`select 1 from slack_installation
		where slack_team_id = ${team} and tenant_id = ${may.project.tenantId} and deleted_at is null`;
	if (!connected) return sayCode('slack.team_disconnected', { project: may.project.name });
	const { user, project } = may;
	const s = await loadProjectState(project.id, { pending: await edits.batching(user, project) });
	if (!s.hasBacklog) return sayCode('slack.no_backlog', { project: project.name });
	const link =
		r.link && /^https:\/\/([a-z0-9-]+\.)+slack\.com\/[^\s()<>]*$/.test(r.link) ? r.link : null;
	const by = user.byEmail ? `${writtenName(user.name)} (no GitHub account)` : `@${user.label}`;
	const date = now.toISOString().slice(0, 10);
	const said = (id: string, result: Awaited<ReturnType<typeof edits.edit>>) => {
		const text = told(id, 'raised', result, origin);
		return result.kind === 'merged' || result.kind === 'queued' || result.kind === 'pending'
			? `${text} ${origin}/p/${project.param}/i/${encodeURIComponent(id)}`
			: text;
	};
	// A Backlog.md folder takes a task instead (PM42 §6.3), with the same report as its description.
	if (s.readOnly) {
		const raised = raisedItem({
			id: '',
			title: r.title,
			type: r.type,
			detail: r.detail,
			by,
			link,
			date,
			inBugsFile: false
		});
		try {
			const result = await addTask(
				user,
				project,
				{
					title: raised.title,
					// What they typed can't open one of the file's sections.
					description: (raised.body ?? '').replaceAll('<!--', '<! --'),
					assignees: [],
					priority: '',
					labels: r.type === 'bug' ? ['bug'] : []
				},
				s.taskSetup,
				s.usedIds
			);
			return said(result.id, result);
		} catch (e) {
			return failure(e, origin);
		}
	}
	const inBugs = r.type === 'bug' && !!s.bugsFile;
	const id = suggestId(inBugs ? s.bugPrefix : s.newIdPrefix, s.usedIds);
	const item = raisedItem({
		id,
		title: r.title,
		type: r.type,
		detail: r.detail,
		by,
		link,
		date,
		inBugsFile: inBugs
	});
	const op: Op = {
		op: 'add',
		item,
		to: inBugs ? (bugsPosition(s.items, 'end') ?? { section: 0, at: 'end' }) : { triage: true }
	};
	try {
		const result = await edits.edit(user, project, op, null, inBugs ? s.bugsFile : null);
		return said(id, result);
	} catch (e) {
		return failure(e, origin);
	}
}

/** A direct message from the app, for answers with no message to reply under. */
export async function tell(
	team: string,
	slackUser: string,
	text: string,
	/** Whose Slack user it is, when they are linked: without it the record names nobody. */
	accountId?: string
): Promise<void> {
	const bot = await botToken(team);
	if (!bot) return;
	await logged(
		{ kind: 'slack_reply', channel: 'slack', recipient: slackUser, accountId },
		async () => {
			const { channel } = await slackApi<{ channel: { id: string } }>(
				'conversations.open',
				{ users: slackUser },
				bot
			);
			await slackApi('chat.postMessage', { channel: channel.id, text, unfurl_links: false }, bot);
		}
	);
}
