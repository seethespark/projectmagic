// Accept in bulk (PM68): the built items the project's `accept` setting covers, for a person to
// untick any and accept the rest as one commit.
import { evidenceFor } from '#lib/core/evidence.ts';
import { fingerprint, verdicts } from '#lib/server/accept.ts';
import { loadEvents } from '#lib/server/delivery.ts';
import { asMessage } from '#lib/server/edit-actions.ts';
import { edits } from '#lib/server/edits.ts';
import { loadProjectState } from '#lib/server/project-state.ts';
import { inline } from '#lib/server/views.ts';
import { error, fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { errorBody, sayCode } from '#lib/text.ts';

async function judged(projectId: string) {
	// As saved on main: an edit nobody has saved yet can't change what is covered.
	const s = await loadProjectState(projectId, { pending: false });
	const { prs } = await loadEvents(projectId);
	return { s, prs, found: await verdicts(projectId, s, prs) };
}

export const load: PageServerLoad = async ({ locals, params, url }) => {
	void params.repo; // a dependency, so moving between projects re-runs this load
	const { s, prs, found } = await judged(locals.project!.id);
	if (s.readOnly) error(403, errorBody('item.read_only'));
	const built = s.items.filter((i) => i.status === 'built');
	const view = (i: (typeof built)[number]) => ({
		id: i.id,
		seen: `${i.id}:${fingerprint(i.source)}`,
		titleHtml: inline(s, i.title),
		waitingHtml: i.waiting ? inline(s, i.waiting) : null,
		change: i.change,
		rule: found[i.id]?.rule ?? null,
		why: found[i.id]?.why ?? null,
		evidence: evidenceFor({ id: i.id, body: i.body }, prs)
	});
	const rows = built.map(view);
	const count = (k: string) => Math.max(0, Number(url.searchParams.get(k)) || 0);
	return {
		policy: s.accept,
		auto: s.acceptAuto,
		covered: rows.filter((r) => r.rule),
		waiting: rows.filter((r) => !r.rule),
		accepted: count('accepted'),
		skipped: count('skipped'),
		pendingMerge: url.searchParams.has('pending'),
		main: s.main
	};
};

export const actions: Actions = {
	default: async ({ locals, params, request }) => {
		const picked = new Set((await request.formData()).getAll('item').map(String));
		if (!picked.size) return fail(400, { message: sayCode('accept.none_ticked'), reauth: false });
		const { s, found } = await judged(locals.project!.id);
		// Judged again now: an item that changed, or that the rules no longer cover, is left alone.
		const items = s.items.filter(
			(i) => found[i.id]?.rule && picked.has(`${i.id}:${fingerprint(i.source)}`)
		);
		const changed = picked.size - items.length;
		if (!items.length)
			return fail(409, {
				message: sayCode('accept.items_changed'),
				reauth: false
			});
		let out;
		try {
			out = await edits.accept(
				locals.project!,
				locals.user!,
				items.map((i) => ({ item: i, rule: found[i.id].rule }))
			);
		} catch (e) {
			return asMessage(e);
		}
		if (out.detail && !out.saved) return fail(409, { message: out.detail, reauth: false });
		const skipped = changed + items.length - out.saved;
		// One file's commit landed and the next was refused: say so, rather than only count.
		if (out.detail)
			return fail(409, {
				message: sayCode('accept.partly', {
					saved: out.saved,
					total: items.length,
					detail: out.detail
				}),
				reauth: false
			});
		redirect(
			303,
			`/p/${params.repo}/accept?accepted=${out.saved}${skipped ? `&skipped=${skipped}` : ''}${out.pending ? '&pending=1' : ''}${out.lagging ? '&lag=1' : ''}`
		);
	}
};
