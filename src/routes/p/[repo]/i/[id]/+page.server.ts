import { rulesBehind } from '#lib/core/accept.ts';
import { acceptances, verdicts } from '#lib/server/accept.ts';
import { edits } from '#lib/server/edits.ts';
import { findRefs, parseRef } from '#lib/core/crossref.ts';
import { itemLinks, resolve } from '#lib/server/cross.ts';
import { loadProjectState, neighbours, projectState } from '#lib/server/project-state.ts';
import { assigneesInUse } from '#lib/server/item-view.ts';
import { commentFor as initialFor } from '#lib/core/assignee.ts';
import { listMembers } from '#lib/server/members.ts';
import { loadDrift, loadEvents } from '#lib/server/delivery.ts';
import { failedEdits } from '#lib/server/ops-view.ts';
import { evidenceFor } from '#lib/core/evidence.ts';
import { shownState } from '#lib/server/branch-view.ts';
import { deletedItemView, doneItemView, itemView, repoUrl } from '#lib/server/project-views.ts';
import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { errorBody } from '#lib/text.ts';

export const load: PageServerLoad = async ({ locals, params, url }) => {
	// Opened from a branch (PM37): its text, to read. An item the branch lacks is main's page.
	if (url.searchParams.has('branch')) {
		const { state, switcher, marks } = await shownState({ locals, params, url });
		const on = switcher.current;
		const it = on && state.items.find((i) => i.id === params.id);
		if (on && it)
			return {
				branchItem: {
					...itemView(state, it, { drift: [], evidence: null }),
					branch: on.name,
					mark: marks[it.id] ?? null
				}
			};
	}
	const s = await projectState({ locals, params });
	const it = s.items.find((i) => i.id === params.id);
	if (!it) {
		const done = s.done.find((d) => d.id === params.id);
		if (!done) {
			// Deleted with Project Magic's Remove: say so, with its last text (PM24).
			const gone = s.deleted.find((d) => d.id === params.id);
			if (gone) return deletedItemView(s, gone);
			// Just added, and the sync hasn't caught up: say so, and the page refreshes (PM17).
			if (await edits.justAdded(locals.project!.id, params.id))
				return { adding: true, deleted: null, done: null, item: null };
			error(404, errorBody('item.not_found', { id: params.id }));
		}
		const accepted = await acceptances(locals.project!.id);
		return {
			...doneItemView(s, done),
			accepted: accepted.find((a) => a.itemId === done.id) ?? null
		};
	}
	// Across the tenant's repositories (PM36): what its Waiting: names, and who names it.
	const ns = await neighbours(locals);
	const here = locals.project!;
	const elsewhere = itemLinks(ns, here, it.id);
	const waits = it.waiting ? findRefs(it.waiting).map((r) => resolve(ns, s, here, r)) : [];
	const epicRef = it.epic ? parseRef(it.epic) : null;
	// The comment box's For (PM45): the tenant's people, for choices and @mentions.
	const logins = (await listMembers(here.tenantId).catch(() => []))
		// Someone with no GitHub account (PM70) has no login to mention.
		.filter((m) => !m.disabled && !m.email)
		.map((m) => m.login);
	const commentFor = initialFor(it.assignee, locals.user?.githubLogin ?? '');
	// What to check before accepting a built item (PM39), from the merged PR that names it.
	const evidence =
		it.status === 'built'
			? await loadEvents(here.id).then(
					(e) => evidenceFor({ id: it.id, body: it.body }, e.prs),
					() => null
				)
			: null;
	// Whether the accept setting covers it, or why it waits (PM68), from the item as saved on main.
	const verdict =
		it.status === 'built' && s.accept !== 'none'
			? ((await verdicts(here.id, await loadProjectState(here.id, { pending: false })))[it.id] ??
				null)
			: null;
	const accepted = await acceptances(here.id);
	const drift = (await loadDrift(s, here.id))[it.id] ?? [];
	const forChoices = [
		...new Set([...assigneesInUse(s), ...logins.map((l) => `person.${l}`), commentFor])
	]
		.filter(Boolean)
		.sort();
	return {
		adding: false,
		deleted: null,
		done: null,
		// Your own edit of this item that didn't reach GitHub (PM54).
		failed: locals.user
			? ((await failedEdits(locals.user.id, [locals.project!.id], it.id))[0] ?? null)
			: null,
		item: {
			...itemView(s, it, { drift, evidence }),
			commentFor,
			forChoices,
			logins,
			epicHref: epicRef
				? `/p/${ns.find((n) => n.project.param.toLowerCase() === epicRef.repo)?.project.param ?? epicRef.repo}/epics#${epicRef.id}`
				: it.epic
					? `/p/${here.param}/epics#${it.epic}`
					: null,
			waits,
			elsewhere
		},
		repoUrl: repoUrl(s),
		main: s.main,
		accept: s.accept,
		verdict: verdict && { ...verdict, auto: s.acceptAuto },
		accepted: it.status === 'done' ? (accepted.find((a) => a.itemId === it.id) ?? null) : null,
		behind:
			it.type === 'bug' && it.found === 'production'
				? rulesBehind([it.id], () => it.body, accepted, new Date().toISOString()).filter(
						(a) => a.itemId !== it.id
					)
				: []
	};
};
