import { demo, DEMO_BASE, DEMO_GITHUB } from '#lib/server/demo/index.ts';
import type { LayoutServerLoad } from './$types';

// The parts of a project's layout data its pages read (src/routes/p/[repo]/+layout.server.ts).
export const load: LayoutServerLoad = () => {
	const { state: s } = demo();
	return {
		project: {
			base: DEMO_BASE,
			github: DEMO_GITHUB,
			owner: s.owner,
			repo: s.repo,
			name: s.name,
			lastSyncAt: s.lastSyncAt,
			hasBacklog: true,
			readOnly: false,
			taskFolderIgnored: false,
			canEdit: false,
			canEditFiles: false,
			canAccept: false,
			counts: { items: s.items.length, done: s.done.length }
		}
	};
};
