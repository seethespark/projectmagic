// Project Magic's Slack app (PM43). A team admin adds it to their Slack workspace; each person links
// their own Slack account by signing in with Slack, never by a matching name or address; and each
// morning the app sends each of them a direct message of what waits on them, across the teams that
// added it to that workspace. Off unless `slack.on`, with the app's ID and secret.
import { logged, NotSent } from './communication-log.ts';
import { TOKEN_ENCRYPTION_KEY } from '$app/env/private';
import { isOn, sessionSecret, text } from './settings.ts';
import { formatId, parseId } from '#lib/core/ids.ts';
import {
	SLACK_BOT_SCOPES,
	SLACK_USER_SCOPES,
	slackDigest,
	type SlackMessage
} from '#lib/core/slack.ts';
import { decrypt, encrypt, sign, unsign } from './crypto.ts';
import { change, write } from './actor.ts';
import { db } from './db.ts';
import { failed } from './ops.ts';
import { DigestReads, whatWaitsOn } from './personal-digest.ts';
import { tenantsOf } from './tenants.ts';
import { can } from '#lib/core/access.ts';
import { membershipsOf, userById } from './users.ts';
import { m, sayCode } from '#lib/text.ts';

/** How long a trip to Slack and back may take. */
const STATE_MINUTES = 15;
const BUDGET_MS = 60_000;
const GIVE_UP = 3;

export const slackOn = () =>
	isOn('slack.on') && !!(text('slack.client_id') && text('slack.client_secret'));

/** Slack's refusal: its `error` code, such as `invalid_auth` or `channel_not_found`. */
export class SlackRefused extends NotSent {
	constructor(
		readonly method: string,
		readonly code: string
	) {
		// Being told to slow down is a failure to send, not a no.
		super(code === 'ratelimited' ? 'failed' : 'refused', `Slack refused ${method}: ${code}`);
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
const key = () => `${sessionSecret()}:slack`;
type Trip = 'install' | 'link';

// The state carries formatted ids (it goes to Slack and back through the browser); a link's has no team.
function state(trip: Trip, userId: string, tenantId: string | null, now: number): string {
	const until = Math.floor(now / 1000) + STATE_MINUTES * 60;
	const team = tenantId ? formatId('tenant', tenantId) : '-';
	return sign(`${trip}.${formatId('account', userId)}.${team}.${until}`, key());
}

/** The team a trip began for (a link's is `-`), if the state is genuine, in date and this person's. */
function readState(trip: Trip, raw: string, userId: string, now: number): string | null {
	const [t, who, team, until] = unsign(raw, key())?.split('.') ?? [];
	if (t !== trip || !who || parseId('account', who) !== userId || !team) return null;
	if (!(now <= Number(until) * 1000)) return null;
	return team === '-' ? (trip === 'link' ? '-' : null) : parseId('tenant', team);
}

const back = (origin: string, trip: Trip) =>
	`${origin}/slack/${trip === 'install' ? 'installed' : 'linked'}`;

/** Where a team admin goes to add the app to their workspace. */
export function installUrl(tenantId: string, userId: string, origin: string, now = Date.now()) {
	const q = new URLSearchParams({
		client_id: text('slack.client_id')!,
		scope: SLACK_BOT_SCOPES.join(','),
		redirect_uri: back(origin, 'install'),
		state: state('install', userId, tenantId, now)
	});
	return `https://slack.com/oauth/v2/authorize?${q}`;
}

/** Where a person goes to sign in with Slack, so that we learn who they are there. */
export function linkUrl(userId: string, origin: string, now = Date.now()) {
	const q = new URLSearchParams({
		response_type: 'code',
		scope: SLACK_USER_SCOPES.join(' '),
		client_id: text('slack.client_id')!,
		redirect_uri: back(origin, 'link'),
		state: state('link', userId, null, now)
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
	if (q.get('error')) return { ok: false, reason: sayCode('slack.connect_cancelled') };
	const tenantId = readState('install', q.get('state') ?? '', userId, now);
	if (!tenantId)
		return {
			ok: false,
			reason: sayCode('slack.link_expired')
		};
	const [user, tenants, memberships] = await Promise.all([
		userById(userId),
		tenantsOf(userId),
		membershipsOf(userId)
	]);
	const tenant = tenants.find((t) => t.id === tenantId) ?? null;
	if (!can(user, 'tenant.settings', { tenant, memberships }))
		return { ok: false, reason: sayCode('slack.needs_admin') };
	const r = await slackApi<{
		access_token: string;
		bot_user_id?: string;
		team?: { id: string; name: string };
	}>('oauth.v2.access', {
		client_id: text('slack.client_id')!,
		client_secret: text('slack.client_secret')!,
		code: q.get('code') ?? '',
		redirect_uri: back(origin, 'install')
	});
	if (!r.team?.id) return { ok: false, reason: sayCode('slack.no_workspace') };
	const sealed = encrypt(r.access_token, TOKEN_ENCRYPTION_KEY);
	const [before] = await db()<{ slack_team_id: string; bot_token_enc: string }[]>`
		select slack_team_id, bot_token_enc from slack_installation
		where tenant_id = ${tenantId} and deleted_at is null`;
	await change(async (tx) => {
		await tx`insert into slack_installation (tenant_id, slack_team_id, slack_team_name, bot_token_enc,
				bot_user_id, origin, installed_by_account_id)
			values (${tenantId}, ${r.team!.id}, ${r.team!.name}, ${sealed}, ${r.bot_user_id ?? null},
				${origin}, ${userId})
			on conflict (tenant_id) do update set slack_team_id = excluded.slack_team_id,
				slack_team_name = excluded.slack_team_name, bot_token_enc = excluded.bot_token_enc,
				bot_user_id = excluded.bot_user_id, origin = excluded.origin,
				installed_by_account_id = excluded.installed_by_account_id, installed_at = now(),
				last_error = null, failed_at = null, deleted_at = null`;
		// One app in one workspace has one token: a team that added it before uses the new one.
		await tx`update slack_installation set bot_token_enc = ${sealed}, slack_team_name = ${r.team!.name}
			where slack_team_id = ${r.team!.id} and tenant_id <> ${tenantId} and deleted_at is null`;
		await tx`insert into audit_entry (tenant_id, actor_account_id, action, target, data_json)
			values (${tenantId}, ${userId}, 'tenant.slack_app.added', ${`tenant:${tenantId}`},
				${tx.json({ workspace: r.team!.name })})`;
	});
	// Moving to another workspace takes the app out of the old one, unless another team uses it.
	if (before && before.slack_team_id !== r.team.id) {
		const [shared] = await db()`select 1 from slack_installation
				where slack_team_id = ${before.slack_team_id} and deleted_at is null`;
		if (!shared)
			await slackApi('auth.revoke', {}, decrypt(before.bot_token_enc, TOKEN_ENCRYPTION_KEY)).catch(
				() => {}
			);
	}
	return {
		ok: true,
		tenantId,
		done: m.slack_connected({ workspace: r.team.name })
	};
}

/** Takes the app out of a team's workspace: the token is revoked, if Slack still takes it. */
export async function removeInstall(tenantId: string, actorId: string | null): Promise<void> {
	const [r] = await write<
		{ bot_token_enc: string; slack_team_name: string; slack_team_id: string }[]
	>`
		with old as (
			select tenant_id, bot_token_enc from slack_installation
			where tenant_id = ${tenantId} and deleted_at is null for update)
		update slack_installation i set deleted_at = now(), bot_token_enc = null
		from old where i.tenant_id = old.tenant_id
		returning old.bot_token_enc, i.slack_team_name, i.slack_team_id`;
	if (!r) return;
	await db()`insert into audit_entry (tenant_id, actor_account_id, action, target, data_json)
		values (${tenantId}, ${actorId}, 'tenant.slack_app.removed', ${`tenant:${tenantId}`},
			${db().json({ workspace: r.slack_team_name, ...(actorId ? {} : { by: 'Slack' }) })})`;
	// Another team may have added the app to the same workspace, with the same token: it keeps it.
	const [shared] = await db()`select 1 from slack_installation
		where slack_team_id = ${r.slack_team_id} and deleted_at is null`;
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
	const [r] = await db()<
		{ slack_team_name: string; last_error: string | null; linked: number }[]
	>`select i.slack_team_name, i.last_error, (
			select count(*)::int from slack_link l
			join tenant_membership m on m.account_id = l.account_id and m.deleted_at is null
			where l.deleted_at is null and l.slack_team_id = i.slack_team_id and m.tenant_id = i.tenant_id
		) as linked
		from slack_installation i where i.tenant_id = ${tenantId} and i.deleted_at is null`;
	return {
		workspace: r?.slack_team_name ?? null,
		lastError: r?.last_error ?? null,
		linked: r?.linked ?? 0
	};
}

/** The end of a person's trip: their Slack account, in a workspace one of their teams added. */
export async function finishLink(
	userId: string,
	q: URLSearchParams,
	origin: string,
	now = Date.now()
): Promise<Done> {
	if (q.get('error')) return { ok: false, reason: sayCode('slack.link_cancelled') };
	if (!readState('link', q.get('state') ?? '', userId, now))
		return {
			ok: false,
			reason: sayCode('slack.link_expired')
		};
	const t = await slackApi<{ access_token: string }>('openid.connect.token', {
		client_id: text('slack.client_id')!,
		client_secret: text('slack.client_secret')!,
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
	if (!slackUser || !team) return { ok: false, reason: sayCode('slack.no_user') };
	const [user, tenants] = await Promise.all([userById(userId), tenantsOf(userId)]);
	const connected = new Set(
		(
			await db()<{ tenant_id: string }[]>`
				select tenant_id from slack_installation
				where slack_team_id = ${team} and deleted_at is null`
		).map((x) => String(x.tenant_id))
	);
	const inOne = tenants.some(
		(tenant) => connected.has(tenant.id) && can(user, 'tenant.view', { tenant, memberships: [] })
	);
	if (!inOne)
		return {
			ok: false,
			reason: me['https://slack.com/team_name']
				? sayCode('slack.no_team_here', { workspace: me['https://slack.com/team_name'] })
				: sayCode('slack.no_team')
		};
	await change(async (tx) => {
		// A Slack account is one person's: linking it here unlinks it from anyone else.
		await tx`update slack_link set deleted_at = now()
			where slack_team_id = ${team} and slack_user_id = ${slackUser}
			and account_id <> ${userId} and deleted_at is null`;
		await tx`insert into slack_link (account_id, slack_team_id, slack_user_id)
			values (${userId}, ${team}, ${slackUser})
			on conflict (account_id, slack_team_id) where deleted_at is null
			do update set slack_user_id = excluded.slack_user_id, digest = true, linked_at = now()`;
	});
	return { ok: true, done: m.slack_linked() };
}

/** A person's linked Slack accounts, by workspace, for their Settings; null when Slack is off. */
export async function slackLinks(userId: string): Promise<{
	links: { team: string; workspace: string; digest: boolean }[];
	canLink: boolean;
} | null> {
	if (!slackOn()) return null;
	const links = await db()<{ team: string; workspace: string; digest: boolean }[]>`
		select l.slack_team_id as team, coalesce(max(i.slack_team_name), 'a workspace no team uses now') as workspace,
			l.digest
		from slack_link l left join slack_installation i on i.slack_team_id = l.slack_team_id
			and i.deleted_at is null
			and i.tenant_id in (select tenant_id from tenant_membership
				where account_id = ${userId} and deleted_at is null)
		where l.account_id = ${userId} and l.deleted_at is null
		group by l.slack_team_id, l.digest order by 2`;
	const [can] = await db()`select 1 from slack_installation i join tenant_membership m
		on m.tenant_id = i.tenant_id and m.deleted_at is null
		where i.deleted_at is null and m.account_id = ${userId} limit 1`;
	return { links, canLink: !!can };
}

export async function setSlackDigest(userId: string, team: string, on: boolean): Promise<void> {
	await write`update slack_link set digest = ${on}
		where account_id = ${userId} and slack_team_id = ${team} and deleted_at is null`;
}

export async function unlinkSlack(userId: string, team: string): Promise<void> {
	await write`update slack_link set deleted_at = now()
		where account_id = ${userId} and slack_team_id = ${team} and deleted_at is null`;
}

/** Sends one message to a person's direct messages with the app. */
async function sendTo(
	token: string,
	slackUser: string,
	m: SlackMessage,
	about: { accountId: string; tenantId: string }
): Promise<void> {
	await logged(
		{ ...about, kind: 'daily_slack', channel: 'slack', recipient: slackUser, subject: m.text },
		() => postTo(token, slackUser, m)
	);
}

async function postTo(token: string, slackUser: string, m: SlackMessage): Promise<void> {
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
	const due = await db()<
		{ user_id: string; team: string; slack_user: string; last: string | null }[]
	>`select l.account_id as user_id, l.slack_team_id as team, l.slack_user_id as slack_user,
			l.digest_sent_on::text as last
		from slack_link l join account u on u.account_id = l.account_id and u.deleted_at is null
		where l.deleted_at is null and l.digest and u.disabled_at is null
			and (l.digest_sent_on is null or l.digest_sent_on < current_date)
			and exists (select 1 from slack_installation i
				join tenant_membership m on m.tenant_id = i.tenant_id and m.deleted_at is null
				join tenant t on t.tenant_id = i.tenant_id and t.deleted_at is null
				where i.deleted_at is null and i.slack_team_id = l.slack_team_id
					and m.account_id = l.account_id and t.status = 'active')
		order by l.digest_sent_on nulls first, l.account_id`;
	const reads = new DigestReads();
	const started = Date.now();
	let bad = 0;
	for (const [n, r] of due.entries()) {
		if (bad >= GIVE_UP || Date.now() - started > BUDGET_MS) {
			out.left = due.length - n;
			break;
		}
		const userId = String(r.user_id);
		const [mine] = await write`
			update slack_link set digest_sent_on = current_date
			where account_id = ${userId} and slack_team_id = ${r.team} and digest and deleted_at is null
				and (digest_sent_on is null or digest_sent_on < current_date)
			returning account_id`;
		if (!mine) continue;
		// The teams that added the app to this workspace and that the person is in now.
		const installs = await db()<{ tenant_id: string; bot_token_enc: string; origin: string }[]>`
			select i.tenant_id, i.bot_token_enc, i.origin from slack_installation i
			join tenant_membership m on m.tenant_id = i.tenant_id and m.account_id = ${userId}
				and m.deleted_at is null
			join tenant t on t.tenant_id = i.tenant_id and t.status = 'active' and t.deleted_at is null
			where i.deleted_at is null and i.slack_team_id = ${r.team} order by i.installed_at`;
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
			const message = slackDigest(
				projects,
				notices,
				`${by.origin}/settings#slack`,
				!!text('slack.signing_secret')
			);
			if (message) {
				await sendTo(decrypt(by.bot_token_enc, TOKEN_ENCRYPTION_KEY), r.slack_user, message, {
					accountId: userId,
					tenantId: String(by.tenant_id)
				});
				out.sent++;
			}
			bad = 0;
		} catch (e) {
			out.failed++;
			await write`update slack_link set digest_sent_on = ${r.last}::date
				where account_id = ${userId} and slack_team_id = ${r.team}`;
			if (e instanceof SlackRefused && e.gone) {
				// The workspace took the app away: every team that added it there stops trying.
				for (const i of installs) await removeInstall(String(i.tenant_id), null);
				continue;
			}
			if (e instanceof SlackRefused)
				await write`update slack_installation set last_error = ${e.code}, failed_at = now()
					where tenant_id = ${by.tenant_id} and deleted_at is null`;
			bad++;
			await failed('slack', { tenantId: String(by.tenant_id), trigger: 'digest' }, e);
		}
	}
	return out;
}
