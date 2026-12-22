// What was sent to whom, by email and Slack (PM99). Who it went to is masked before it leaves here.
import { maskRecipient } from '#lib/core/communication.ts';
import { recentCommunications } from '#lib/server/communication-log.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async () => {
	const rows = await recentCommunications();
	return { sent: rows?.map((r) => ({ ...r, recipient: maskRecipient(r.recipient) })) ?? null };
};
