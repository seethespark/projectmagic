import { changes, LOGGED } from '#lib/server/changes.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url }) => {
	const get = (k: string) => url.searchParams.get(k)?.trim() || undefined;
	const filter = {
		table: get('table'),
		row: get('row'),
		actor: get('actor'),
		from: get('from'),
		to: get('to')
	};
	const found = await changes({ ...filter, before: get('before') });
	const older = new URLSearchParams(
		Object.entries(filter).flatMap(([k, v]) => (v ? [[k, v]] : []))
	);
	if (found?.next) older.set('before', found.next);
	return {
		rows: found?.rows ?? null,
		older: found?.next ? `?${older}` : null,
		tables: Object.keys(LOGGED),
		filter
	};
};
