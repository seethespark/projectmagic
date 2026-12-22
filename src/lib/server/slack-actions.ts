// Accept and Send back from the Slack app's daily message (PM43). Slack posts each press to
// /api/slack/interact, signed with the app's signing secret. The press is the person whose Slack
// account it came from, linked by signing in with Slack, and the edit is made as them, by the same path
// as the Board: with their own GitHub sign-in, or by the GitHub App for someone without GitHub (PM70).
// Their rights are checked again now, not when the message was sent.
import { logged, NotSent } from './communication-log.ts';
import { TOKEN_ENCRYPTION_KEY } from '$app/env/private';
import { text } from './settings.ts';
import { can } from '#lib/core/access.ts';
import { parseId } from '#lib/core/ids.ts';
import { quoteAgentMentions } from '#lib/core/assignee.ts';
import { writtenName } from '#lib/core/by-email.ts';
import { statusChange } from '#lib/core/edit-form.ts';
import { readButton, sendBackView } from '#lib/core/slack.ts';
import { SpliceError, type Op } from '#lib/core/splice.ts';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { decrypt } from './crypto.ts';
import { db } from './db.ts';
import { edits, type EditResult } from './edits.ts';
import { failed } from './ops.ts';
import { loadProjectState } from './project-state.ts';
import { projectById, type ProjectRow } from './projects.ts';
import { slackApi } from './slack.ts';
import { tenantsOf } from './tenants.ts';
import { membershipsOf, userById, type SessionUser } from './users.ts';
import { ReauthRequired } from './user-token.ts';
import { WriteError } from './write.ts';
import { m, sayCode } from '#lib/text.ts';

/** How old a signed request may be: older ones are refused, so one can't be replayed later. */
const SKEW_S = 300;

/** Why a request isn't taken as Slack's, or null when it is: its signature is `v0=` and an HMAC-SHA256 of
 * `v0:<timestamp>:<body>`. The reason is for Operations (BUG26), never for whoever sent it. */
export function refusal(
	body: string,
	timestamp: string | null,
	signature: string | null,
	now = Date.now(),
	secret = text('slack.signing_secret') ?? undefined
): string | null {
	if (!secret) return 'The Slack signing secret is not set, so nothing from Slack can be checked';
	if (!timestamp || !signature || !/^\d+$/.test(timestamp)) return 'The request is not signed';
	if (Math.abs(now / 1000 - Number(timestamp)) > SKEW_S)
		return 'The request was signed more than five minutes ago';
	const want = Buffer.from(
		`v0=${createHmac('sha256', secret).update(`v0:${timestamp}:${body}`).digest('hex')}`
	);
	const got = Buffer.from(signature);
	return want.length === got.length && timingSafeEqual(want, got)
		? null
		: 'The signature doesn’t match the Slack signing secret';
}

/** The Project Magic person a Slack account is linked to, in a workspace a team still connects. */
export async function linkedPerson(team: string, slackUser: string): Promise<string | null> {
	const [r] = await db()<{ account_id: string }[]>`
		select l.account_id from slack_link l join account u on u.account_id = l.account_id and u.deleted_at is null
		where l.deleted_at is null and l.slack_team_id = ${team} and l.slack_user_id = ${slackUser}
			and u.disabled_at is null
			and exists (select 1 from slack_installation i
				where i.slack_team_id = l.slack_team_id and i.deleted_at is null)`;
	return r ? String(r.account_id) : null;
}

/** A workspace's bot token, from any team that connected it, for opening the Send back form. */
async function botToken(team: string): Promise<string | null> {
	const [r] = await db()<{ bot_token_enc: string }[]>`
		select bot_token_enc from slack_installation
		where slack_team_id = ${team} and deleted_at is null limit 1`;
	return r ? decrypt(r.bot_token_enc, TOKEN_ENCRYPTION_KEY) : null;
}

type Act = { user: SessionUser; project: ProjectRow; ok: true } | { ok: false; text: string };

/** The person and the project, if they may still do this there. The project is named as a button or
 * a form carries it: its formatted id. */
export async function mayAct(
	userId: string,
	projectId: string,
	action: 'accept' | 'edit'
): Promise<Act> {
	const id = parseId('project', projectId);
	const [user, project] = await Promise.all([userById(userId), id ? projectById(id) : null]);
	if (!user || !project) return { ok: false, text: sayCode('slack.project_gone') };
	const tenant = (await tenantsOf(userId)).find((t) => t.id === project.tenantId) ?? null;
	const memberships = await membershipsOf(userId);
	if (!can(user, action, { tenant, project, memberships }))
		return {
			ok: false,
			text: sayCode(action === 'accept' ? 'slack.may_not_accept' : 'slack.may_not_edit', {
				project: project.name
			})
		};
	return { ok: true, user, project };
}

/** The item as this person would edit it now, as the item page reads it. */
async function itemNow(user: SessionUser, project: ProjectRow, id: string) {
	const pending = await edits.batching(user, project);
	const s = await loadProjectState(project.id, { pending });
	return s.items.find((i) => i.id === id) ?? null;
}

const DID = {
	accepted: m.slack_did_accepted,
	sent_back: m.slack_did_sent_back,
	raised: m.slack_did_raised
};

/** What happened, in a sentence for Slack. */
export function told(
	id: string,
	act: keyof typeof DID,
	result: EditResult,
	origin: string
): string {
	const did = DID[act]({ id });
	switch (result.kind) {
		case 'merged':
		case 'unchanged':
			return did;
		case 'queued':
			return m.slack_held({ did, origin });
		case 'pending':
			return m.slack_waits({ did, why: result.reason });
		case 'conflict':
			return sayCode('slack.item_changed', { id, origin });
		case 'blocked':
		case 'refused':
			return result.detail;
	}
}

export function failure(e: unknown, origin: string): string {
	if (e instanceof ReauthRequired)
		return sayCode('slack.signin_expired', { url: `${origin}/signin` });
	if (e instanceof WriteError || e instanceof SpliceError) return e.message;
	throw e;
}

/** Accept: the item goes to done, recorded as an acceptance, as the Board's Accept does. */
export async function acceptFromSlack(userId: string, value: string, origin: string) {
	const b = readButton(value);
	if (!b) return sayCode('slack.bad_button');
	const may = await mayAct(userId, b.project, 'accept');
	if (!may.ok) return may.text;
	const it = await itemNow(may.user, may.project, b.item);
	if (!it) return sayCode('slack.item_gone', { id: b.item, project: may.project.name });
	if (it.status !== 'built' && it.status !== 'in review')
		return sayCode('slack.nothing_to_accept', { id: it.id, status: it.status });
	const op: Op = { op: 'edit', id: it.id, change: statusChange(it, 'done'), accepted: true };
	try {
		const result = await edits.edit(may.user, may.project, op, null, it.file, it.source);
		return told(it.id, 'accepted', result, origin);
	} catch (e) {
		return failure(e, origin);
	}
}

/** Send back: the person's comment, which sends a built item back to todo, as on the item page. */
export async function sendBackFromSlack(
	userId: string,
	value: string,
	text: string,
	origin: string
) {
	const b = readButton(value);
	if (!b) return sayCode('slack.bad_button');
	const why = text.replace(/\r\n/g, '\n').trim();
	if (!why) return sayCode('slack.say_why');
	if (why.length > 3000) return sayCode('comment.too_long', { most: 3000 });
	const may = await mayAct(userId, b.project, 'edit');
	if (!may.ok) return may.text;
	const it = await itemNow(may.user, may.project, b.item);
	if (!it) return sayCode('slack.item_gone', { id: b.item, project: may.project.name });
	if (it.status !== 'built' && it.status !== 'in review')
		return sayCode('slack.nothing_to_send_back', {
			id: it.id,
			status: it.status,
			url: `${origin}/p/${may.project.param}/i/${encodeURIComponent(it.id)}`
		});
	const user = may.user;
	const op: Op = {
		op: 'comment',
		id: it.id,
		by: user.byEmail ? writtenName(user.name) : user.label,
		...(user.byEmail ? { named: true } : {}),
		date: new Date().toISOString().slice(0, 10),
		text: why
	};
	try {
		const result = await edits.edit(user, may.project, op, null, it.file, it.source);
		if (result.kind !== 'conflict' && result.kind !== 'blocked' && result.kind !== 'refused')
			await edits
				.commentOnPrs(
					user,
					may.project,
					it.prs,
					{ id: it.id, url: `${origin}/p/${may.project.param}/i/${encodeURIComponent(it.id)}` },
					quoteAgentMentions(why)
				)
				.catch((e) => failed('slack', { projectId: may.project.id, trigger: 'send back' }, e));
		return told(it.id, 'sent_back', result, origin);
	} catch (e) {
		return failure(e, origin);
	}
}

/** Opens the Send back form, which must happen within Slack's three seconds. */
export async function openSendBack(
	team: string,
	triggerId: string,
	value: string,
	responseUrl: string
): Promise<void> {
	const token = await botToken(team);
	const b = readButton(value);
	if (!token || !b) return;
	await slackApi(
		'views.open',
		{
			trigger_id: triggerId,
			view: sendBackView(b.item, JSON.stringify({ value, responseUrl }))
		},
		token
	);
}

/** Tells the person how it went, under the message they pressed it in. */
export async function reply(responseUrl: string, text: string): Promise<void> {
	if (!/^https:\/\/hooks\.slack\.com\//.test(responseUrl)) return;
	// Slack's address for the reply doesn't say who it goes to.
	await logged({ kind: 'slack_reply', channel: 'slack' }, async () => {
		const res = await fetch(responseUrl, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ response_type: 'ephemeral', replace_original: false, text }),
			signal: AbortSignal.timeout(10_000)
		});
		if (!res.ok)
			throw new NotSent(res.status < 500 ? 'refused' : 'failed', `Slack said ${res.status}`);
	}).catch((e) => {
		// The record says so; there is nobody left to tell.
		if (!(e instanceof NotSent)) throw e;
	});
}

/** The origin for links: the one the team's admin used when connecting the workspace. */
export async function originFor(team: string): Promise<string> {
	const [r] = await db()<{ origin: string }[]>`
		select origin from slack_installation
		where slack_team_id = ${team} and deleted_at is null order by installed_at limit 1`;
	return r?.origin ?? 'https://projectmagic.work';
}
