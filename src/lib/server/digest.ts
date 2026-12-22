// The daily digest (PM39): what waits on a person across a tenant's projects, posted to the Slack
// incoming webhook a tenant admin set. Sent by the daily cron after the sync, at most once a day,
// and never when nothing waits.
import { logged, NotSent } from './communication-log.ts';
import { sayCode } from '#lib/text.ts';
import { TOKEN_ENCRYPTION_KEY } from '$app/env/private';
import { founderQueue } from '#lib/core/delivery.ts';
import { digestMessage, type DigestItem, type DigestProject } from '#lib/core/evidence.ts';
import { decrypt, encrypt } from './crypto.ts';
import { change, write } from './actor.ts';
import { db } from './db.ts';
import { loadEvents } from './delivery.ts';
import { loadProjectState } from './project-state.ts';
import { allProjects } from './projects.ts';
import { errorText } from '#lib/core/ops.ts';
import { failed } from './ops.ts';

/** Whether the tenant has a webhook set, and its last failure (PM54). */
export async function slackDigest(tenantId: string): Promise<{
	connected: boolean;
	lastError: string | null;
	failedAt: string | null;
} | null> {
	const [f] = await db()<
		{
			slack_webhook_enc: string | null;
			digest_last_error: string | null;
			digest_failed_at: Date | null;
		}[]
	>`select slack_webhook_enc, digest_last_error, digest_failed_at from tenant_setting
		where tenant_id = ${tenantId} and deleted_at is null`;
	return {
		connected: !!f?.slack_webhook_enc,
		lastError: f?.digest_last_error ?? null,
		failedAt: f?.digest_failed_at?.toISOString() ?? null
	};
}

/** Sets the webhook (encrypted) and the origin for links, or removes it with null. */
export async function setSlackWebhook(
	tenantId: string,
	actorId: string,
	url: string | null,
	origin: string
): Promise<void> {
	const sealed = url ? encrypt(url.trim(), TOKEN_ENCRYPTION_KEY) : null;
	await change(async (tx) => {
		await tx`insert into tenant_setting (tenant_id, slack_webhook_enc, digest_origin)
			values (${tenantId}, ${sealed}, ${origin})
			on conflict (tenant_id) do update set slack_webhook_enc = excluded.slack_webhook_enc,
				digest_origin = excluded.digest_origin, deleted_at = null`;
		await tx`insert into audit_entry (tenant_id, actor_account_id, action, target, data_json)
			values (${tenantId}, ${actorId}, ${url ? 'tenant.slack.set' : 'tenant.slack.removed'},
				${`tenant:${tenantId}`}, ${tx.json({})})`;
	});
}

/** What waits on a person in one project, oldest first, or null if it has no backlog. */
export async function projectDigest(
	p: { id: string; param: string },
	origin: string,
	now = Date.now()
): Promise<DigestProject | null> {
	const s = await loadProjectState(p.id);
	if (!s.hasBacklog) return null;
	const { changes } = await loadEvents(p.id).catch(() => ({ changes: [] }));
	const url = `${origin}/p/${p.param}`;
	const itemUrl = (id: string) => `${url}/i/${encodeURIComponent(id)}`;
	const replies: DigestItem[] = s.items
		.filter((i) => i.reply)
		.map((i) => ({
			id: i.id,
			title: i.titleText,
			kind: 'reply',
			waiting: null,
			days: null,
			url: itemUrl(i.id)
		}));
	const queue: DigestItem[] = founderQueue(
		s.items
			.filter((i) => !i.reply)
			.map((i) => ({
				id: i.id,
				title: i.titleText,
				status: i.status,
				waiting: i.waiting,
				assignee: i.assignee
			})),
		changes,
		now
	).map((f) => ({
		id: f.id,
		title: f.title,
		kind: f.status === 'built' ? 'built' : 'blocked',
		waiting: f.waiting,
		days: f.days,
		url: itemUrl(f.id)
	}));
	return { name: s.name, url, items: [...replies, ...queue] };
}

/** The Slack message of what waits on a person in each of the tenant's projects. */
export async function digestFor(tenantId: string, origin: string, now = Date.now()) {
	const projects: DigestProject[] = [];
	for (const p of await allProjects(tenantId)) {
		const d = await projectDigest(p, origin, now);
		if (d) projects.push(d);
	}
	return digestMessage(projects);
}

/** Posts to a Slack incoming webhook; the alerts (PM55) use it too. */
export async function post(
	webhook: string,
	message: { text: string },
	about: { kind: 'alert' } | { kind: 'team_digest'; tenantId: string }
): Promise<void> {
	await logged(
		{
			...about,
			channel: 'slack',
			// A digest's first line is its count; the rest quotes repositories and isn't kept.
			subject:
				about.kind === 'team_digest' ? message.text.split('\n')[0].replaceAll('*', '') : null,
			body: message.text
		},
		() => deliver(webhook, message)
	);
}

async function deliver(webhook: string, message: { text: string }): Promise<void> {
	const res = await fetch(webhook, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify(message),
		signal: AbortSignal.timeout(10_000)
	});
	if (!res.ok) {
		const said = sayCode('slack.webhook_refused', {
			status: res.status,
			said: (await res.text()).slice(0, 200)
		});
		// A 4xx is Slack saying no; anything else, or being told to slow down, is a failure.
		if (res.status >= 400 && res.status < 500 && res.status !== 429)
			throw new NotSent('refused', said);
		throw new Error(said);
	}
}

/** Sends one tenant's digest now (the settings page's *Send now*). False when nothing waits. */
export async function sendDigestNow(tenantId: string, origin: string): Promise<boolean> {
	const [r] = await db()<{ slack_webhook_enc: string | null }[]>`
		select slack_webhook_enc from tenant_setting where tenant_id = ${tenantId} and deleted_at is null`;
	if (!r?.slack_webhook_enc) throw new Error(sayCode('slack.no_webhook'));
	const message = await digestFor(tenantId, origin);
	if (!message) return false;
	try {
		await post(decrypt(r.slack_webhook_enc, TOKEN_ENCRYPTION_KEY), message, {
			kind: 'team_digest',
			tenantId
		});
	} catch (e) {
		await digestFailed(tenantId, e);
		throw e;
	}
	await digestOk(tenantId);
	return true;
}

/** Sends a tenant's digest again with the origin its admin set, from the Operations tab (PM51). */
export async function resendDigest(tenantId: string): Promise<boolean> {
	const [r] = await db()<{ digest_origin: string | null }[]>`
		select digest_origin from tenant_setting where tenant_id = ${tenantId} and deleted_at is null`;
	if (!r?.digest_origin) throw new Error(sayCode('slack.no_webhook'));
	return sendDigestNow(tenantId, r.digest_origin);
}

/** A digest Slack refused, kept for the tenant's settings and the Operations tab (PM54). */
async function digestFailed(tenantId: string, e: unknown): Promise<void> {
	await failed('digest', { tenantId }, e);
	await write`update tenant_setting set digest_last_error = ${errorText(e, 500)}, digest_failed_at = now()
		where tenant_id = ${tenantId}`;
}

async function digestOk(tenantId: string): Promise<void> {
	await write`update tenant_setting set digest_last_error = null, digest_failed_at = null
		where tenant_id = ${tenantId} and digest_last_error is not null`;
}

/** The daily cron: every active tenant with a webhook that hasn't had today's digest. */
export async function sendDigests(): Promise<{ sent: number; failed: number }> {
	const rows = await db()<
		{ tenant_id: string; slack_webhook_enc: string; digest_origin: string | null }[]
	>`select s.tenant_id, s.slack_webhook_enc, s.digest_origin from tenant_setting s
		join tenant t on t.tenant_id = s.tenant_id and t.deleted_at is null
		where s.deleted_at is null and s.slack_webhook_enc is not null and t.status = 'active'
		and (s.digest_sent_on is null or s.digest_sent_on < current_date)`;
	let sent = 0;
	let bad = 0;
	for (const r of rows) {
		try {
			if (!r.digest_origin) continue;
			const message = await digestFor(String(r.tenant_id), r.digest_origin);
			if (message)
				await post(decrypt(r.slack_webhook_enc, TOKEN_ENCRYPTION_KEY), message, {
					kind: 'team_digest',
					tenantId: String(r.tenant_id)
				});
			await write`update tenant_setting set digest_sent_on = current_date
				where tenant_id = ${r.tenant_id}`;
			if (message) sent++;
			await digestOk(String(r.tenant_id));
		} catch (e) {
			bad++;
			await digestFailed(String(r.tenant_id), e);
		}
	}
	return { sent, failed: bad };
}
