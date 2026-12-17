import { demo, DEMO_BASE } from '#lib/server/demo/index.ts';
import { summarise } from '#lib/server/summary.ts';
import type { PageServerLoad } from './$types';

// The overview of one project. Its delivery figures are left out: the demo has no Delivery page.
export const load: PageServerLoad = () => {
	const now = Date.now();
	const { state, evidence } = demo(now);
	const delivery = { has: false, deploysThisWeek: 0, leadTimeHours: null, bugs: 0, queue: 0 };
	return {
		cards: [
			{
				...summarise(state, now),
				base: DEMO_BASE,
				canEdit: false,
				canEditFiles: false,
				canAccept: false,
				delivery: { ...delivery, evidence }
			}
		],
		start: null,
		now
	};
};
