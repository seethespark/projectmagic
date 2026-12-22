// Ask across projects (PM4): one question, answered by the configured model from a digest of
// every project the person can see. Spend is counted per person against the daily token limit.
import { countEvent } from './events.ts';
import { askPrompt, digest, linkAnswer } from '#lib/core/ask.ts';
import { renderMarkdown } from '#lib/core/render.ts';
import { db } from './db.ts';
import { configured } from './inference.ts';
import { aiAllowed, aiTokensLeft } from './plans.ts';
import { completer } from './models.ts';
import { failed, startJob } from './ops.ts';
import type { ProjectState } from '#lib/core/state.ts';
import { sayCode } from '#lib/text.ts';

export type AskResult =
	{ ok: true; html: string; truncated: boolean; projects: number } | { ok: false; reason: string };

export const MAX_QUESTION = 500;

export async function ask(
	tenantId: string,
	userId: string,
	login: string,
	question: string,
	states: ProjectState[]
): Promise<AskResult> {
	const model = configured();
	if (!model) return { ok: false, reason: sayCode('ask.no_model') };
	const q = question.trim();
	if (!q) return { ok: false, reason: sayCode('ask.empty') };
	if (q.length > MAX_QUESTION)
		return { ok: false, reason: sayCode('ask.too_long', { most: MAX_QUESTION }) };

	const scope = `ask:${userId}`;
	// The plan's allowance is the tenant's: inference and every member's questions draw on it (§7.2).
	if (!(await aiAllowed(tenantId))) return { ok: false, reason: sayCode('ask.off_for_team') };
	const left = await aiTokensLeft(tenantId);
	if (left !== null && left <= 0)
		return {
			ok: false,
			reason: sayCode('ask.allowance_used')
		};

	const d = digest(states);
	if (!d.known.size) return { ok: false, reason: sayCode('ask.no_items') };
	const p = askPrompt(q, d, login);
	let reply;
	const job = await startJob('ask', { tenantId });
	const t0 = Date.now();
	try {
		reply = await completer(model)(p.system, p.user, { json: false, maxTokens: 1000 });
	} catch (e) {
		await job.end('failed', e, { ms: Date.now() - t0 });
		return { ok: false, reason: sayCode('ask.no_answer') };
	}
	await job.end(
		reply.text.trim() ? 'ok' : 'failed',
		reply.text.trim() ? undefined : 'empty answer',
		{
			ms: Date.now() - t0,
			tokens: reply.tokens
		}
	);
	const text = reply.text.trim();
	await db()`insert into inference_usage (scope, day, tokens) values (${scope}, current_date, ${reply.tokens})
		on conflict (scope, day) do update set tokens = inference_usage.tokens + excluded.tokens`.catch(
		(e) => failed('ask', { tenantId }, e, { step: 'usage' })
	);
	if (!text) return { ok: false, reason: sayCode('ask.empty_answer') };
	await countEvent('question.asked', 'answered');
	return {
		ok: true,
		html: renderMarkdown(linkAnswer(text, d.known, d.names)),
		truncated: d.truncated,
		projects: states.filter((s) => s.hasBacklog).length
	};
}
