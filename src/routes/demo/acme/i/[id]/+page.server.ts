import { demo } from '#lib/server/demo/index.ts';
import { doneItemView, itemView, repoUrl, type ItemPage } from '#lib/server/project-views.ts';
import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { errorBody } from '#lib/text.ts';

export const load: PageServerLoad = ({ params }): ItemPage => {
	const { state: s, drift, evidence } = demo();
	const it = s.items.find((i) => i.id === params.id);
	if (!it) {
		const done = s.done.find((d) => d.id === params.id);
		if (!done) error(404, errorBody('item.not_found', { id: params.id }));
		return doneItemView(s, done);
	}
	return {
		adding: false,
		deleted: null,
		done: null,
		item: {
			...itemView(s, it, { drift: drift[it.id] ?? [], evidence: evidence[it.id] ?? null }),
			// For commenting and for links between projects: the demo has neither.
			commentFor: '',
			forChoices: [],
			logins: [],
			epicHref: null,
			waits: [],
			elsewhere: { prs: [], waitedOnBy: [] }
		},
		repoUrl: repoUrl(s),
		main: s.main,
		accept: s.accept
	};
};
