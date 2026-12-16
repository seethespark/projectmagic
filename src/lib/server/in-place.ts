// The answer to a form that can be sent from the page itself (lib/in-place.ts) or posted plainly.
import { json, redirect } from '@sveltejs/kit';

export function done(request: Request, back: string, note: string | null = null): Response {
	if (request.headers.get('accept')?.includes('application/json')) return json({ note });
	const flag =
		note === null ? '' : `${back.includes('?') ? '&' : '?'}merge=${encodeURIComponent(note)}`;
	redirect(303, back + flag);
}
