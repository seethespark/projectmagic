// The header's tenant switcher (specs/tenants.md §3.1): remember the tenant, go back to where you were.
import { parseId } from '#lib/core/ids.ts';
import { switchTenant } from '#lib/server/tenants.ts';
import { error, redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { errorBody } from '#lib/text.ts';

export const POST: RequestHandler = async ({ request, locals }) => {
	const form = await request.formData();
	const id = parseId('tenant', form.get('tenant'));
	if (!id || !(await switchTenant(locals.user!.id, id))) error(404, errorBody('page.not_found'));
	// Back to the overview: the page we were on probably isn't in the other tenant.
	redirect(303, '/');
};
