// The cross-site form check (BUG14), done in hooks.server.ts instead of by SvelteKit, so that a route
// that checks its own caller can take a form post from a server. Slack posts button presses as a form,
// with no Origin (PM43), and SvelteKit's own check, which can't make exceptions, refused every one. This
// is the same rule as SvelteKit's `is_csrf_forbidden`, with that exception.

/** Routes that check a signature over the whole request, which stands in for the origin. Each must be a
 * machine route that checks it: routes.test.ts says so. */
export const SIGNED_FORM_ROUTES = new Set(['/api/slack/interact']);

const FORM_TYPES = [
	'application/x-www-form-urlencoded',
	'multipart/form-data',
	'text/plain',
	'application/x-sveltekit-formdata'
];
const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/** Whether a request is a form post from another site, which is refused. */
export function crossSiteForm(r: {
	method: string;
	contentType: string | null;
	origin: string | null;
	selfOrigin: string;
	routeId: string | null;
}): boolean {
	if (!MUTATING.has(r.method.toUpperCase())) return false;
	const type = r.contentType?.split(';')[0].trim().toLowerCase() ?? '';
	if (type && !FORM_TYPES.includes(type)) return false;
	if (r.origin === r.selfOrigin) return false;
	return !(r.routeId && SIGNED_FORM_ROUTES.has(r.routeId));
}
