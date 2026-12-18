import { listUsers, setUserDisabled } from '#lib/server/users.ts';
import { formatId, parseId } from '#lib/core/ids.ts';
import { error, fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url, locals }) => {
	const q = url.searchParams.get('q') ?? '';
	const users = (await listUsers(q)).map((u) => ({ ...u, id: formatId('account', u.id) }));
	return { q, me: formatId('account', locals.user!.id), users };
};

export const actions: Actions = {
	default: async ({ locals, request }) => {
		const f = await request.formData();
		const id = parseId('account', f.get('user'));
		if (!id) error(404, 'Not found');
		if (id === locals.user!.id) return fail(400, { reason: 'You cannot disable yourself.' });
		const r = await setUserDisabled(id, locals.user!.id, f.get('disable') === '1');
		return r.ok ? { done: 'Saved.' } : fail(400, { problem: r.problem });
	}
};
