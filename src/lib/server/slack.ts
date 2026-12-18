// Project Magic's Slack app (PM43). A team admin adds it to their Slack workspace; each person links
// their own Slack account by signing in with Slack, never by a matching name or address; and each
// morning the app sends each of them a direct message of what waits on them, across the teams that
// added it to that workspace. Off while SLACK_CLIENT_ID or SLACK_CLIENT_SECRET is unset, and before
// migration 023.
import {
	SESSION_SECRET,
	SLACK_CLIENT_ID,
	SLACK_CLIENT_SECRET,
	SLACK_SIGNING_SECRET,
	TOKEN_ENCRYPTION_KEY
} from '$app/env/private';
import { slackDigest, type SlackMessage } from '#lib/core/slack.ts';
import { decrypt, encrypt, sign, unsign } from './crypto.ts';
import { db } from './db.ts';
import { failed, missingSchema } from './ops.ts';
import { DigestReads, whatWaitsOn } from './personal-digest.ts';
import { tenantsOf } from './tenants.ts';
import { can } from '#lib/core/access.ts';
import { membershipsOf, userById } from './users.ts';

/** What the bot may do: write to people, in its own direct messages. */
const BOT_SCOPES = ['chat:write', 'im:write'];
/** How long a trip to Slack and back may take. */
const STATE_MINUTES = 15;
const BUDGET_MS = 60_000;
const GIVE_UP = 3;

export const slackOn = () => !!(SLACK_CLIENT_ID && SLACK_CLIENT_SECRET);

/** Slack's refusal: its `error` code, such as `invalid_auth` or `channel_not_found`. */
export class SlackRefused extends Error {
	constructor(
		readonly method: string,
		readonly code: string
	) {
		super(`Slack refused ${method}: ${code}`);
	}
	/** The bot token no longer works: the app was removed from the workspace, or the token revoked. */
	get gone(): boolean {
		return [
			'invalid_auth',
			'account_inactive',
			'token_revoked',
			'not_authed',
			'team_access_not_granted'
		].includes(this.code);
	}
}

export async function slackApi<T>(
	method: string,
	params: Record<string, unknown>,
	token?: string
): Promise<T & { ok: true }> {
	// Form posts, which every method takes (some take nothing else); blocks go as JSON text.
	const body = new URLSearchParams();
	for (const [k, v] of Object.entries(params))
		body.set(k, typeof v === 'string' ? v : JSON.stringify(v));
	const res = await fetch(`https://slack.com/api/${method}`, {
		method: 'POST',
		headers: {
			'content-type': 'application/x-www-form-urlencoded',
			...(token ? { authorization: `Bearer ${token}` } : {})
		},
		body: body.toString(),
		signal: AbortSignal.timeout(10_000)
	});
	if (!res.ok) throw new SlackRefused(method, `http_${res.status}`);
	const j = (await res.json()) as { ok: boolean; error?: string } & T;
	if (!j.ok) throw new SlackRefused(method, j.error ?? 'unknown');
	return j as T & { ok: true };
}

// A key of their own, so that a trip's state can't pass for a session cookie or an email link.
const key = () => `${SESSION_SECRET}:slack`;
type Trip = 'install' | 'link';

function state(trip: Trip, userId: string, tenantId: string, now: number): string {
	const until = Math.floor(now / 1000) + STATE_MINUTES * 60;
	return sign(`${trip}.${userId}.${tenantId}.${until}`, key());
}

function readState(trip: Trip, raw: string, userId: string, now: number): string | null {
	const [t, who, tenantId, until] = unsign(raw, key())?.split('.') ?? [];
	if (t !== trip || who !== userId || !tenantId || now > Number(until) * 1000) return null;
	return tenantId;
}

const back = (origin: string, trip: Trip) =>
	`${origin}/slack/${trip === 'install' ? 'installed' : 'linked'}`;

/** Where a team admin goes to add the app to their workspace. */
export function installUrl(tenantId: string, userId: string, origin: string, now = Date.now()) {
	const q = new URLSearchParams({
		client_id: SLACK_CLIENT_ID!,
		scope: BOT_SCOPES.join(','),
		redirect_uri: back(origin, 'install'),
		state: state('install', userId, tenantId, now)
	});
	return `https://slack.com/oauth/v2/authorize?${q}`;
}

/** Where a person goes to sign in with Slack, so that we learn who they are there. */
export function linkUrl(userId: string, origin: string, now = Date.now()) {
	const q = new URLSearchParams({
		response_type: 'code',
		scope: 'openid',
		client_id: SLACK_CLIENT_ID!,
		redirect_uri: back(origin, 'link'),
		state: state('link', userId, '-', now)
	});
	return `https://slack.com/openid/connect/authorize?${q}`;
}

type Done = { ok: true; done: string } | { ok: false; reason: string };

/** The end of an admin's trip: the bot token is kept, encrypted. */
export async function finishInstall(
	userId: string,
	q: URLSearchParams,
	origin: string,
	now = Date.now()
): Promise<Done & { tenantId?: string }> {
	if (q.get('error'))
		return { ok: false, reason: 'Slack wasn’t connected: it was cancelled in Slack.' };
	const tenantId = readState('install', q.get('state') ?? '', userId, now);
	if (!tenantId)
		return {
			ok: false,
			reason: 'That link has expired or isn’t yours. Start again from Settings.'
		};
	const [user, tenants, memberships] = await Promise.all([
		userById(userId),
		tenantsOf(userId),
		membershipsOf(userId)
	]);
	const tenant = tenants.find((t) => t.id === tenantId) ?? null;
	if (!can(user, 'tenant.settings', { tenant, memberships }))
		return { ok: false, reason: 'Only an admin of the team can add Slack to it.' };
	const r = await slackApi<{
		access_token: string;
		bot_user_id?: string;
		team?: { id: string; name: string };
	}>('oauth.v2.access', {
		client_id: SLACK_CLIENT_ID!,
		client_secret: SLACK_CLIENT_SECRET!,
		code: q.get('code') ?? '',
		redirect_uri: back(origin, 'install')
	});
	if (!r.team?.id) return { ok: false, reason: 'Slack didn’t say which workspace it was.' };
	const sealed = encrypt(r.access_token, TOKEN_ENCRYPTION_KEY);
	const [before] = await db()<{ slack_team_id: string; bot_token_enc: string }[]>`
		select slack_team_id, bot_token_enc from slack_install where tenant_id = ${tenantId}`;
	await db().begin(async (tx) => {
		await tx`insert into slack_install (tenant_id, slack_team_id, slack_team_name, bot_token_enc,
				bot_user_id, origin, installed_by)
			values (${tenantId}, ${r.team!.id}, ${r.team!.name}, ${sealed}, ${r.bot_user_id ?? null},
				${origin}, ${userId})
			on conflict (tenant_id) do update set slack_team_id = excluded.slack_team_id,
				slack_team_name = excluded.slack_team_name, bot_token_enc = excluded.bot_token_enc,
				bot_user_id = excluded.bot_user_id, origin = excluded.origin,
				installed_by = excluded.installed_by, installed_at = now(), last_error = null,
				failed_at = null`;
		// One app in one workspace has one token: a team that added it before uses the new one.
		await tx`update slack_install set bot_token_enc = ${sealed}, slack_team_name = ${r.team!.name}
			where slack_team_id = ${r.team!.id} and tenant_id <> ${tenantId}`;
		await tx`insert into audit_log (tenant_id, actor_user_id, action, target, data_json)
			values (${tenantId}, ${userId}, 'tenant.slack_app.added', ${`tenant:${tenantId}`},
				${tx.json({ workspace: r.team!.name })})`;
	});
	// Moving to another workspace takes the app out of the old one, unless another team uses it.
	if (before && before.slack_team_id !== r.team.id) {
		const [shared] =
			await db()`select 1 from slack_install where slack_team_id = ${before.slack_team_id}`;
		if (!shared)
			await slackApi('auth.revoke', {}, decrypt(before.bot_token_enc, TOKEN_ENCRYPTION_KEY)).catch(
				() => {}
			);
	}
	return {
		ok: true,
		tenantId,
		done: `Slack is connected to ${r.team.name}. Each member links their own account in Settings.`
	};
}

/** Takes the app out of a team's workspace: the token is revoked, if Slack still takes it. */
export async function removeInstall(tenantId: string, actorId: string | null): Promise<void> {
	const [r] = await db()<
		{ bot_token_enc: string; slack_team_name: string; slack_team_id: string }[]
	>`
		delete from slack_install where tenant_id = ${tenantId}
		returning bot_token_enc, slack_team_name, slack_team_id`;
	if (!r) return;
	await db()`insert into audit_log (tenant_id, actor_user_id, action, target, data_json)
		values (${tenantId}, ${actorId}, 'tenant.slack_app.removed', ${`tenant:${tenantId}`},
			${db().json({ workspace: r.slack_team_name, ...(actorId ? {} : { by: 'Slack' }) })})`;
	// Another team may have added the app to the same workspace, with the same token: it keeps it.
	const [shared] = await db()`select 1 from slack_install where slack_team_id = ${r.slack_team_id}`;
	if (shared) return;
	await slackApi('auth.revoke', {}, decrypt(r.bot_token_enc, TOKEN_ENCRYPTION_KEY)).catch(() => {});
}

/** A team's Slack app, for its Settings, or null when it is off. */
export async function slackApp(tenantId: string): Promise<{
	workspace: string | null;
	lastError: string | null;
	linked: number;
} | null> {
	if (!slackOn()) return null;
	try {
		const [r] = await db()<
			{ slack_team_name: string; last_error: string | null; linked: number }[]
		>`select i.slack_team_name, i.last_error, (
				select count(*)::int from slack_link l join tenant_member m on m.user_id = l.user_id
				where l.slack_team_id = i.slack_team_id and m.tenant_id = i.tenant_id
			) as linked
			from slack_install i where i.tenant_id = ${tenantId}`;
		return {
			workspace: r?.slack_team_name ?? null,
			lastError: r?.last_error ?? null,
			linked: r?.linked ?? 0
		};
	} catch (e) {
		if (missingSchema(e)) return null;
		throw e;
	}
}

/** The end of a person's trip: their Slack account, in a workspace one of their teams added. */
export async function finishLink(
	userId: string,
	q: URLSearchParams,
	origin: string,
	now = Date.now()
): Promise<Done> {
	if (q.get('error'))
		return { ok: false, reason: 'Slack wasn’t linked: it was cancelled in Slack.' };
	if (!readState('link', q.get('state') ?? '', userId, now))
		return {
			ok: false,
			reason: 'That link has expired or isn’t yours. Start again from Settings.'
		};
	const t = await slackApi<{ access_token: string }>('openid.connect.token', {
		client_id: SLACK_CLIENT_ID!,
		client_secret: SLACK_CLIENT_SECRET!,
		code: q.get('code') ?? '',
		redirect_uri: back(origin, 'link')
	});
	const me = await slackApi<{
		'https://slack.com/user_id'?: string;
		'https://slack.com/team_id'?: string;
		'https://slack.com/team_name'?: string;
	}>('openid.connect.userInfo', {}, t.access_token);
	const slackUser = me['https://slack.com/user_id'];
	const team = me['https://slack.com/team_id'];
	if (!slackUser || !team) return { ok: false, reason: 'Slack didn’t say who you are there.' };
	const [user, tenants] = await Promise.all([userById(userId), tenantsOf(userId)]);
	const connected = new Set(
		(
			await db()<{ tenant_id: string }[]>`
				select tenant_id from slack_install where slack_team_id = ${team}`
		).map((x) => String(x.tenant_id))
	);
	const inOne = tenants.some(
		(tenant) => connected.has(tenant.id) && can(user, 'tenant.view', { tenant, memberships: [] })
	);
	if (!inOne)
		return {
			ok: false,
			reason: `None of your teams has added Project Magic to ${me['https://slack.com/team_name'] ?? 'that Slack workspace'}. Ask a team admin to connect it in Settings.`
		};
	await db().begin(async (tx) => {
		// A Slack account is one person's: linking it here unlinks it from anyone else.
		await tx`delete from slack_link where slack_team_id = ${team} and slack_user_id = ${slackUser}
			and user_id <> ${userId}`;
		await tx`insert into slack_link (user_id, slack_team_id, slack_user_id)
			values (${userId}, ${team}, ${slackUser})
			on conflict (user_id, slack_team_id) do update set slack_user_id = excluded.slack_user_id,
				digest = true, linked_at = now()`;
	});
	return { ok: true, done: 'Your Slack account is linked. The daily message starts tomorrow.' };
}

/** A person's linked Slack accounts, by workspace, for their Settings; null when Slack is off. */
export async function slackLinks(userId: string): Promise<{
	links: { team: string; workspace: string; digest: boolean }[];
	canLink: boolean;
} | null> {
	if (!slackOn()) return null;
	try {
		const links = await db()<{ team: string; workspace: string; digest: boolean }[]>`
			select l.slack_team_id as team, coalesce(max(i.slack_team_name), 'a workspace no team uses now') as workspace,
				l.digest
			from slack_link l left join slack_install i on i.slack_team_id = l.slack_team_id
				and i.tenant_id in (select tenant_id from tenant_member where user_id = ${userId})
			where l.user_id = ${userId}
			group by l.slack_team_id, l.digest order by 2`;
		const [can] = await db()`select 1 from slack_install i join tenant_member m
			on m.tenant_id = i.tenant_id where m.user_id = ${userId} limit 1`;
		return { links, canLink: !!can };
	} catch (e) {
		if (missingSchema(e)) return null;
		throw e;
	}
}

export async function setSlackDigest(userId: string, team: string, on: boolean): Promise<void> {
	await db()`update slack_link set digest = ${on} where user_id = ${userId} and slack_team_id = ${team}`;
}

export async function unlinkSlack(userId: string, team: string): Promise<void> {
	await db()`delete from slack_link where user_id = ${userId} and slack_team_id = ${team}`;
}

/** Sends one message to a person's direct messages with the app. */
async function sendTo(token: string, slackUser: string, m: SlackMessage): Promise<void> {
	const { channel } = await slackApi<{ channel: { id: string } }>(
		'conversations.open',
		{ users: slackUser },
		token
	);
	await slackApi(
		'chat.postMessage',
		{ channel: channel.id, text: m.text, blocks: m.blocks, unfurl_links: false },
		token
	);
}

/**
 * The daily message (cron), to each linked person with it on and not sent today: what waits on them
 * in the teams that added the app to that workspace and that they are still in. Claimed before it is
 * sent and given back if it fails, as the email is.
 */
export async function sendSlackDigests(
	now = Date.now()
): Promise<{ sent: number; failed: number; left: number }> {
	const out = { sent: 0, failed: 0, left: 0 };
	if (!slackOn()) return out;
	let due: { user_id: string; team: string; slack_user: string; last: string | null }[];
	try {
		due = await db()`
			select l.user_id, l.slack_team_id as team, l.slack_user_id as slack_user,
				l.digest_sent_on::text as last
			from slack_link l join app_user u on u.id = l.user_id
			where l.digest and u.disabled_at is null
				and (l.digest_sent_on is null or l.digest_sent_on < current_date)
				and exists (select 1 from slack_install i join tenant_member m on m.tenant_id = i.tenant_id
					join tenant t on t.id = i.tenant_id
					where i.slack_team_id = l.slack_team_id and m.user_id = l.user_id and t.status = 'active')
			order by l.digest_sent_on nulls first, l.user_id`;
	} catch (e) {
		if (missingSchema(e)) return out;
		throw e;
	}
	const reads = new DigestReads();
	const started = Date.now();
	let bad = 0;
	for (const [n, r] of due.entries()) {
		if (bad >= GIVE_UP || Date.now() - started > BUDGET_MS) {
			out.left = due.length - n;
			break;
		}
		const userId = String(r.user_id);
		const [mine] = await db()`
			update slack_link set digest_sent_on = current_date
			where user_id = ${userId} and slack_team_id = ${r.team} and digest
				and (digest_sent_on is null or digest_sent_on < current_date)
			returning user_id`;
		if (!mine) continue;
		// The teams that added the app to this workspace and that the person is in now.
		const installs = await db()<{ tenant_id: string; bot_token_enc: string; origin: string }[]>`
			select i.tenant_id, i.bot_token_enc, i.origin from slack_install i
			join tenant_member m on m.tenant_id = i.tenant_id and m.user_id = ${userId}
			join tenant t on t.id = i.tenant_id and t.status = 'active'
			where i.slack_team_id = ${r.team} order by i.installed_at`;
		const by = installs[0];
		if (!by) continue;
		try {
			const { projects, notices } = await whatWaitsOn(userId, {
				origin: by.origin,
				last: r.last,
				channel: 'slack',
				reads,
				now,
				tenants: new Set(installs.map((i) => String(i.tenant_id)))
			});
			const m = slackDigest(
				projects,
				notices,
				`${by.origin}/settings#slack`,
				!!SLACK_SIGNING_SECRET
			);
			if (m) {
				await sendTo(decrypt(by.bot_token_enc, TOKEN_ENCRYPTION_KEY), r.slack_user, m);
				out.sent++;
			}
			bad = 0;
		} catch (e) {
			out.failed++;
			await db()`update slack_link set digest_sent_on = ${r.last}::date
				where user_id = ${userId} and slack_team_id = ${r.team}`;
			if (e instanceof SlackRefused && e.gone) {
				// The workspace took the app away: every team that added it there stops trying.
				for (const i of installs) await removeInstall(String(i.tenant_id), null);
				continue;
			}
			if (e instanceof SlackRefused)
				await db()`update slack_install set last_error = ${e.code}, failed_at = now()
					where tenant_id = ${by.tenant_id}`;
			bad++;
			await failed('slack', { tenantId: String(by.tenant_id), trigger: 'digest' }, e);
		}
	}
	return out;
}
