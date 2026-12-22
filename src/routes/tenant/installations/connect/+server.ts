// Send the person to GitHub's install page, with a single-use state that brings them back to this tenant.
import { text } from '#lib/server/settings.ts';
import { newSetupState } from '#lib/server/installations.ts';
import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ locals }) => {
	const slug = text('github.app_slug');
	if (!slug)
		redirect(
			303,
			`/tenant/installations?error=${encodeURIComponent('The GitHub App’s URL name (github.app_slug) is not set, so the install link cannot be made.')}`
		);
	const state = await newSetupState(locals.user!.id, locals.tenant!.id);
	redirect(
		303,
		`https://github.com/apps/${encodeURIComponent(slug)}/installations/new?state=${state}`,
		{
			external: ['https://github.com']
		}
	);
};
