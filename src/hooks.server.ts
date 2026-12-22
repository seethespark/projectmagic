// Every request: who is signed in (re-read, so disabling takes effect at once), which tenant they
// are working in, and whether the route allows them (specs/tenants.md §5, §6.4). The rule for
// each route is in #lib/server/routes.
import { can } from '#lib/core/access.ts';
import { projectByRepo, tenantsWithRepo } from '#lib/server/projects.ts';
import { noteDeploy } from '#lib/server/insights.ts';
import { refuse } from '#lib/server/refused.ts';
import { ROUTES } from '#lib/server/routes.ts';
import { loadSettings, text } from '#lib/server/settings.ts';
import { clearSession, readSession, SESSION_COOKIE } from '#lib/server/session.ts';
import {
	claimGithubRefresh,
	githubRolesDue,
	refreshGithubRoles
} from '#lib/server/github-roles.ts';
import {
	accessCtx,
	currentTenant,
	supportTenant,
	switchTenant,
	tenantsOf
} from '#lib/server/tenants.ts';
import { userClient } from '#lib/server/user-token.ts';
import { waitUntil } from '@vercel/functions';
import { actAs, setActor, write } from '#lib/server/actor.ts';
import { sessionUser } from '#lib/server/users.ts';
import { error, redirect } from '@sveltejs/kit';
import { sequence, type Handle, type HandleServerError } from '@sveltejs/kit/hooks';
import { paraglideMiddleware } from '#lib/paraglide/server.js';
import { errorText } from '#lib/core/ops.ts';
import { crossSiteForm } from '#lib/core/csrf.ts';
import { failed, recordError } from '#lib/server/ops.ts';
// Registers the alerts' check after a recorded failure (PM55).
import '#lib/server/alerts.ts';
import { sayCode } from '#lib/text.ts';

const app: Handle = async ({ event, resolve }) => {
	event.locals.user = null;
	event.locals.memberships = [];
	event.locals.tenant = null;
	event.locals.tenants = [];
	event.locals.project = null;
	event.locals.states = new Map();

	const id = event.route.id;
	waitUntil(noteDeploy());
	// Before anything reads a setting (PM94). With none to go on, nothing is answered: a sign-in would
	// look lost and a webhook badly signed, which GitHub doesn't send again. The health check still
	// says what is wrong.
	if (!(await loadSettings()) && id !== '/api/health')
		return new Response(sayCode('setting.unread'), {
			status: 503,
			headers: { 'retry-after': '5', 'content-type': 'text/plain; charset=utf-8' }
		});

	if (
		crossSiteForm({
			method: event.request.method,
			contentType: event.request.headers.get('content-type'),
			origin: event.request.headers.get('origin'),
			selfOrigin: event.url.origin,
			routeId: id
		})
	) {
		const message = `Cross-site ${event.request.method} form submissions are forbidden`;
		return event.request.headers.get('accept') === 'application/json'
			? Response.json({ message }, { status: 403 })
			: new Response(message, { status: 403 });
	}
	const access = id === null ? null : ROUTES[id];
	if (id !== null && !access) error(500, `Route ${id} has no access rule`);

	// Machine endpoints check their own caller; everything else needs to know who is signed in.
	if (access?.kind !== 'machine') {
		const userId = readSession(event.cookies.get(SESSION_COOKIE), text('session.secret') ?? '');
		const found = userId ? await sessionUser(userId) : null;
		if (found && !found.user.disabledAt) {
			event.locals.user = found.user;
			setActor(found.user.id);
			event.locals.memberships = found.memberships;
			event.locals.tenants = await tenantsOf(found.user.id);
			event.locals.tenant = currentTenant(event.locals.tenants);
			// A platform admin in a support session sees that tenant, read-only (specs/tenants.md §6.3).
			if (found.user.platformRole === 'admin')
				event.locals.tenant = (await supportTenant(found.user.id)) ?? event.locals.tenant;
			const t = event.locals.tenant;
			if (t && !t.support) {
				// Their GitHub permissions decide their roles, refreshed in the background when due (§6.1),
				// and a note of when they were last here, at most every ten minutes.
				const uid = found.user.id;
				if (
					found.user.githubId &&
					t.access === 'github' &&
					t.status === 'active' &&
					githubRolesDue(t.githubSyncedAt)
				)
					waitUntil(
						claimGithubRefresh(uid, t.id)
							.then(async (go) => {
								if (go) await refreshGithubRoles(userClient(uid), uid, t.id);
							})
							.catch((e) => failed('github roles', { tenantId: t.id }, e))
					);
				waitUntil(
					Promise.resolve(
						write`update tenant_membership set last_seen_at = now()
							where tenant_id = ${t.id} and account_id = ${uid} and deleted_at is null
							and (last_seen_at is null or last_seen_at < now() - interval '10 minutes')`
					).catch(() => {})
				);
			}
		} else if (userId) clearSession(event.cookies);
	}
	const user = event.locals.user;
	if (!access) return resolve(event); // no route: SvelteKit's 404

	const signIn = () => redirect(303, `/signin?next=${encodeURIComponent(event.url.pathname)}`);
	const ctx = () => accessCtx(event.locals);
	switch (access.kind) {
		case 'public':
		case 'machine':
			break;
		case 'signed-in':
			if (!user) signIn();
			break;
		case 'platform':
			if (!user) signIn();
			if (!can(user, access.action, ctx())) return refuse(event, 'platform');
			break;
		case 'tenant':
			if (!user) signIn();
			if (!can(user, access.action, ctx())) {
				const t = event.locals.tenant;
				return refuse(event, t && t.status !== 'active' ? 'team-not-active' : 'team');
			}
			break;
		case 'project': {
			if (!user) signIn();
			const repo = event.params.repo;
			const tenant = event.locals.tenant;
			const project = repo && tenant ? await projectByRepo(tenant.id, repo) : null;
			// A link from another of your tenants (`/p/web` when this tenant has no `web`) switches to
			// the one tenant of yours that has it. If several do, it is a 404 until the switcher asks.
			if (!project && repo && event.request.method === 'GET') {
				const others = event.locals.tenants.filter((t) => t.id !== tenant?.id);
				const hits = await tenantsWithRepo(
					others.map((t) => t.id),
					repo
				);
				if (hits.length === 1 && (await switchTenant(user!.id, hits[0])))
					redirect(303, event.url.pathname + event.url.search);
			}
			// A project the user can't see, or that is another tenant's, doesn't exist for them:
			// 404, not 403.
			if (!project || !can(user, 'view', accessCtx(event.locals, project)))
				return refuse(event, 'not-found');
			if (!can(user, access.action, accessCtx(event.locals, project)))
				return refuse(event, 'project');
			event.locals.project = project;
			break;
		}
	}
	return resolve(event);
};

/** An unexpected error (PM48): recorded with a reference the person can quote, which the error
 * page shows. Errors the app means (`error(403, …)`) and SvelteKit's own, such as a 404, are not
 * faults, and keep their status and message. */
/** The reader's locale (PM92): a cookie, then the browser's language, then en-GB, set for the request
 * and written into `<html lang>`. No locale in URLs, so the request is never rewritten. */
const i18n: Handle = ({ event, resolve }) =>
	paraglideMiddleware(event.request, ({ locale }) =>
		resolve(event, { transformPageChunk: ({ html }) => html.replace('%paraglide.lang%', locale) })
	);

/** What a request changes is logged as its person's (PM90), once `app` has read who that is. */
const actor: Handle = ({ event, resolve }) => actAs(null, () => resolve(event));

export const handle = sequence(i18n, actor, app);

export const handleError: HandleServerError = async (caught) => {
	if (caught.kind !== 'unknown') return;
	const { error, event } = caught;
	const ref = await recordError({
		source: 'server',
		route: event.route.id,
		method: event.request.method,
		status: 500,
		message: errorText(error),
		stack: error instanceof Error ? (error.stack ?? null) : null,
		userId: event.locals.user?.id ?? null,
		tenantId: event.locals.tenant?.id ?? null,
		projectId: event.locals.project?.id ?? null
	});
	return { message: sayCode('server.unexpected'), code: 'server.unexpected', ref };
};
