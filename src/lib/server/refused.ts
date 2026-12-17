// A page the access check in hooks.server.ts refuses (BUG5). The check runs before SvelteKit picks a
// page, so an error thrown there gets a bare fallback page. Instead the hook answers with
// `/refused/[why]`, which fails on purpose with the same status, and so shows the app's error page.
// Nothing about the project or team asked for is read, or passed on: only which refusal it was.
import { error, type RequestEvent } from '@sveltejs/kit';

export const REFUSALS = {
	// The same for a project that doesn't exist and one the person can't see.
	'not-found': { status: 404, message: 'Not found' },
	project: { status: 403, message: 'Your role on this project doesn’t allow this.' },
	team: { status: 403, message: 'Your role in this team doesn’t allow this.' },
	'team-not-active': { status: 403, message: 'This opens once your team is active.' },
	platform: { status: 403, message: 'Only Project Magic’s administrators can open this.' }
} as const;
export type Refusal = keyof typeof REFUSALS;

/** The response for a refused page. Anything but a page being opened (a form, data, an image, an
 * endpoint's JSON) gets the plain error, as before. */
export async function refuse(event: RequestEvent, why: Refusal): Promise<Response> {
	const { status, message } = REFUSALS[why];
	const opening =
		event.request.method === 'GET' &&
		!event.isDataRequest &&
		!event.isSubRequest &&
		!!event.request.headers.get('accept')?.includes('text/html');
	if (opening) {
		const page = await event
			.fetch(`/refused/${why}`, { headers: { accept: 'text/html' } })
			.catch(() => null);
		if (page?.status === status)
			return new Response(await page.text(), {
				status,
				headers: {
					'content-type': 'text/html; charset=utf-8',
					'cache-control': 'private, no-store'
				}
			});
	}
	error(status, message);
}
