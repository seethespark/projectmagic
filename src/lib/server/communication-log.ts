// Records each message before it is sent, and how it went (PM99; docs/data-design-2.md §2). A fault in
// the record never stops the message: a sign-in link matters more than the note that it went.
import { KEPT_DAYS, KINDS, type Kind, type Outcome } from '#lib/core/communication.ts';
import { errorText, redact } from '#lib/core/ops.ts';
import { db } from './db.ts';
import { countEvent } from './events.ts';
import { failed } from './ops.ts';

export interface Message {
	kind: Kind;
	channel: 'email' | 'slack';
	accountId?: string | null;
	tenantId?: string | null;
	invitationId?: string | null;
	recipient?: string | null;
	subject?: string | null;
	/** Kept only for a kind that says so. */
	body?: string | null;
}

/** A sender's way of saying how a message didn't go, where `failed` would be wrong. */
export class NotSent extends Error {
	constructor(
		readonly outcome: 'refused' | 'not set up' | 'failed',
		message: string
	) {
		super(message);
	}
}

/** The table is added by a migration that runs after the deploy. */
const noTable = (e: unknown) => (e as { code?: string }).code === '42P01';

async function open(m: Message): Promise<string | null> {
	const { category, body } = KINDS[m.kind];
	try {
		// Who it went to is kept only with something that will clear it: their account or their invitation.
		const recipient = m.accountId || m.invitationId ? (m.recipient ?? null) : null;
		const [r] = await db()<{ id: string }[]>`
			insert into communication_log
				(kind, category, channel, account_id, tenant_id, invitation_id, recipient, subject, body)
			values (${m.kind}, ${category}, ${m.channel}, ${m.accountId ?? null}, ${m.tenantId ?? null},
				${m.invitationId ?? null}, ${recipient}, ${m.subject ?? null}, ${body ? (m.body ?? null) : null})
			returning communication_log_id as id`;
		return r.id;
	} catch (e) {
		if (!noTable(e)) await failed('communication log', {}, e);
		return null;
	}
}

async function close(id: string, outcome: Outcome, error: string | null): Promise<void> {
	try {
		await db()`update communication_log set outcome = ${outcome}, error = ${error}
			where communication_log_id = ${id}`;
	} catch (e) {
		await failed('communication log', {}, e);
	}
}

/** Sends a message by `send`, with its record. What `send` throws is thrown on. */
export async function logged<T>(m: Message, send: () => Promise<T>): Promise<T> {
	const id = await open(m);
	try {
		const result = await send();
		if (id) await close(id, 'sent', null);
		await countEvent('message.sent', m.kind);
		return result;
	} catch (e) {
		if (id)
			await close(
				id,
				e instanceof NotSent ? e.outcome : 'failed',
				redact(errorText(e)).slice(0, 500)
			);
		throw e;
	}
}

/** Removes the rows past their keeping. Run by the daily tidy. */
export async function purgeCommunicationLog(): Promise<number> {
	try {
		const r =
			await db()`delete from communication_log where created_at < now() - make_interval(days =>
			case category when 'internal' then ${KEPT_DAYS.internal}::int else ${KEPT_DAYS.operational}::int end)`;
		return r.count;
	} catch (e) {
		if (noTable(e)) return 0;
		throw e;
	}
}

export interface SentRow {
	kind: Kind;
	channel: string;
	team: string | null;
	at: string;
	outcome: Outcome;
	recipient: string | null;
}

/** The latest messages, for Admin → Support. Recipients as stored: the page's loader masks them. */
export async function recentCommunications(limit = 200): Promise<SentRow[] | null> {
	try {
		const rows = await db()<
			{
				kind: Kind;
				channel: string;
				team: string | null;
				created_at: Date;
				outcome: Outcome;
				recipient: string | null;
			}[]
		>`select c.kind, c.channel, t.name as team, c.created_at, c.outcome, c.recipient
			from communication_log c left join tenant t on t.tenant_id = c.tenant_id
			where c.deleted_at is null order by c.created_at desc limit ${limit}`;
		return rows.map(({ created_at, ...r }) => ({ ...r, at: created_at.toISOString() }));
	} catch (e) {
		if (noTable(e)) return null;
		throw e;
	}
}
