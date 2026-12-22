import { auditLog, auditTargets } from '#lib/server/platform.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const rows = await auditLog(locals.tenant!.id, 300);
	return { rows, targets: await auditTargets(locals.tenant!.id, rows) };
};
