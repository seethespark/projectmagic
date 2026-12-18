import { formatId } from '#lib/core/ids.ts';
import { listTenants } from '#lib/server/platform.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url }) => {
	const q = url.searchParams.get('q') ?? '';
	return {
		q,
		tenants: (await listTenants(q)).map((t) => ({ ...t, id: formatId('tenant', t.id) }))
	};
};
