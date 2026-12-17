import { rulesBehind } from '#lib/core/accept.ts';
import { acceptances } from '#lib/server/accept.ts';
import { loadDelivery } from '#lib/server/delivery.ts';
import { projectState } from '#lib/server/project-state.ts';
import { inline } from '#lib/server/views.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params }) => {
	const s = await projectState({ locals, params });
	const d = await loadDelivery(s, locals.project!.id);
	// The text of an item, shipped or not, for tracing a production bug to what a rule accepted (PM68).
	const textOf = (id: string) =>
		s.items.find((i) => i.id.toLowerCase() === id.toLowerCase())?.body ??
		s.done.find((x) => x.id.toLowerCase() === id.toLowerCase())?.body ??
		null;
	const accepted = await acceptances(locals.project!.id);
	const titleOf = new Map(s.items.map((i) => [i.id, i.titleText]));
	return {
		...d,
		// Every figure is empty, so the page says what will fill it in (PM79).
		nothing:
			!d.realDeploys &&
			!d.leadTimes.length &&
			!d.restores.length &&
			!d.failure.count &&
			!d.throughput.some((p) => p.value) &&
			!d.itemsTimed &&
			!d.founder.length &&
			!d.health.runs &&
			!d.health.unstarted,
		// Kept to the figures' evidence: the lists that back them.
		leadTimes: d.leadTimes
			.slice(-15)
			.reverse()
			.map((t) => ({
				number: t.pr.number,
				title: t.pr.title,
				url: t.pr.url ?? null,
				hours: t.hours
			})),
		restores: d.restores.slice(0, 15).map((r) => ({
			number: r.pr.number,
			title: r.pr.title,
			url: r.pr.url ?? null,
			from: r.fromKind,
			hours: r.hours,
			deployed: r.deploy?.at ?? null,
			behind: rulesBehind(r.pr.backlog, textOf, accepted, r.pr.at)
		})),
		founder: d.founder.map((f) => ({
			...f,
			titleHtml: inline(s, titleOf.get(f.id) ?? f.title),
			waitingHtml: f.waiting ? inline(s, f.waiting) : null
		})),
		githubDeployments: `https://github.com/${s.owner}/${s.repo}/deployments`,
		githubActions: `https://github.com/${s.owner}/${s.repo}/actions?query=branch%3A${encodeURIComponent(s.main)}`
	};
};
