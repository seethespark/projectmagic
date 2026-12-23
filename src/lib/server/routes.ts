// What every route requires (spec §11.2). The hook looks each request's route up here and checks
// it with can(); a route missing from this table is refused, and a test fails until it is added.
import type { PlatformAction, ProjectAction, TenantAction } from '#lib/core/access.ts';

export type RouteAccess =
	/** Anyone, signed in or not. */
	| { kind: 'public' }
	/** Any signed-in user; what they see is filtered by can(). */
	| { kind: 'signed-in' }
	/** A project from the `[repo]` param; a project the user can't view is a 404. */
	| { kind: 'project'; action: ProjectAction }
	/** A tenant page, in the current tenant. */
	| { kind: 'tenant'; action: TenantAction }
	/** A platform admin page. */
	| { kind: 'platform'; action: PlatformAction }
	/** Machine endpoints that verify their own caller: the webhook's signature, the cron's secret. */
	| { kind: 'machine' };

export const ROUTES: Record<string, RouteAccess> = {
	// Signed out, the home page; signed in, the overview.
	'/': { kind: 'public' },
	// Only ever an error page, for what the hook refused (BUG5).
	'/refused/[why]': { kind: 'public' },
	'/search': { kind: 'signed-in' },
	'/activity': { kind: 'signed-in' },
	'/settings/ai': { kind: 'signed-in' },
	'/settings/batch': { kind: 'signed-in' },
	'/feedback': { kind: 'signed-in' },
	'/ask': { kind: 'signed-in' },
	'/tenant/switch': { kind: 'signed-in' },
	'/welcome': { kind: 'signed-in' },
	'/settings': { kind: 'signed-in' },
	// Public, as someone invited by email has no account yet (PM70); the page asks for one where it must.
	'/invite/[token]': { kind: 'public' },
	'/tenant/members': { kind: 'tenant', action: 'tenant.members' },
	'/tenant/access': { kind: 'tenant', action: 'tenant.members' },
	'/tenant/billing': { kind: 'tenant', action: 'tenant.billing' },
	'/tenant/billing/return': { kind: 'tenant', action: 'tenant.billing' },
	// The stub provider's own page, standing in for a payment provider's; it checks the checkout is yours.
	'/billing/stub/[checkout]': { kind: 'signed-in' },
	'/tenant/audit': { kind: 'tenant', action: 'tenant.audit' },
	'/tenant': { kind: 'tenant', action: 'tenant.settings' },
	'/tenant/installations': { kind: 'tenant', action: 'tenant.installations' },
	'/tenant/installations/connect': { kind: 'tenant', action: 'tenant.installations' },
	'/tenant/installations/claim': { kind: 'tenant', action: 'tenant.installations' },
	// GitHub redirects here after the install; the state token says which tenant, and the route checks it.
	'/tenant/installations/setup': { kind: 'signed-in' },
	'/tenant/settings': { kind: 'tenant', action: 'tenant.settings' },
	'/tenant/delete': { kind: 'tenant', action: 'tenant.delete' },
	'/admin': { kind: 'platform', action: 'platform.tenants' },
	'/admin/tenants': { kind: 'platform', action: 'platform.tenants' },
	'/admin/tenants/[id]': { kind: 'platform', action: 'platform.tenants' },
	'/admin/installations': { kind: 'platform', action: 'platform.tenants' },
	'/admin/settings': { kind: 'platform', action: 'platform.settings' },
	'/admin/tiers': { kind: 'platform', action: 'platform.tiers' },
	'/admin/users': { kind: 'platform', action: 'platform.users' },
	'/admin/agents': { kind: 'platform', action: 'platform.settings' },
	// An agent's token is checked by the endpoint (PM96).
	'/insights/v1/[endpoint]': { kind: 'machine' },
	// A person's agent, with their token (PM41).
	'/mcp': { kind: 'machine' },
	'/admin/support': { kind: 'platform', action: 'platform.support' },
	'/admin/support/end': { kind: 'platform', action: 'platform.support' },
	'/admin/audit': { kind: 'platform', action: 'platform.tenants' },
	'/admin/audit/changes': { kind: 'platform', action: 'platform.tenants' },
	'/admin/feedback': { kind: 'platform', action: 'platform.tenants' },
	// Operations (PM51): Project Magic's own health, metadata only.
	'/admin/ops': { kind: 'platform', action: 'platform.tenants' },
	'/admin/ops/errors': { kind: 'platform', action: 'platform.tenants' },
	'/admin/ops/errors/[fingerprint]': { kind: 'platform', action: 'platform.tenants' },
	'/admin/ops/jobs': { kind: 'platform', action: 'platform.tenants' },
	'/admin/ops/webhooks': { kind: 'platform', action: 'platform.tenants' },
	'/admin/ops/project/[id]': { kind: 'platform', action: 'platform.tenants' },
	// The demo (PM74): fixed, made-up data, read from no database.
	'/demo': { kind: 'public' },
	'/demo/acme': { kind: 'public' },
	'/demo/acme/board': { kind: 'public' },
	'/demo/acme/plan': { kind: 'public' },
	'/demo/acme/done': { kind: 'public' },
	'/demo/acme/i/[id]': { kind: 'public' },
	'/demo/github/[...path]': { kind: 'public' },
	'/about': { kind: 'public' },
	'/privacy': { kind: 'public' },
	// Help (PM98), written in help/*.md: the same for everyone, and read from no database.
	'/help': { kind: 'public' },
	'/help/[page]': { kind: 'public' },
	// Links in emails (PM44), opened on any device: the signed token says whose they are.
	'/email/confirm/[token]': { kind: 'public' },
	'/email/unsubscribe/[token]': { kind: 'public' },
	// Where Slack sends people back (PM43): the signed state says whose trip it was.
	'/slack/installed': { kind: 'signed-in' },
	'/slack/linked': { kind: 'signed-in' },
	'/signin': { kind: 'public' },
	'/signin/email/[token]': { kind: 'public' },
	'/auth/github': { kind: 'public' },
	'/auth/github/callback': { kind: 'public' },
	'/auth/signout': { kind: 'public' },
	'/api/github/webhook': { kind: 'machine' },
	'/api/cron/sync': { kind: 'machine' },
	// Slack's button presses (PM43): signed with the app's signing secret.
	'/api/slack/interact': { kind: 'machine' },
	// Browser errors (PM48): from anyone, rate limited by the route itself.
	'/api/client-error': { kind: 'public' },
	// For an outside uptime check (PM56): no secrets and no tenant data.
	'/api/health': { kind: 'public' },
	'/p/[repo]': { kind: 'project', action: 'view' },
	'/p/[repo]/board': { kind: 'project', action: 'view' },
	'/p/[repo]/raw/[...path]': { kind: 'project', action: 'view' },
	'/p/[repo]/epics': { kind: 'project', action: 'view' },
	'/p/[repo]/delivery': { kind: 'project', action: 'view' },
	'/p/[repo]/plan': { kind: 'project', action: 'view' },
	'/p/[repo]/done': { kind: 'project', action: 'view' },
	'/p/[repo]/branches': { kind: 'project', action: 'view' },
	'/p/[repo]/docs/[...path]': { kind: 'project', action: 'view' },
	'/p/[repo]/i/[id]': { kind: 'project', action: 'view' },
	'/p/[repo]/i/[id]/edit': { kind: 'project', action: 'edit' },
	'/p/[repo]/accept': { kind: 'project', action: 'accept' },
	'/p/[repo]/new': { kind: 'project', action: 'edit' },
	'/p/[repo]/edit-doc/[...path]': { kind: 'project', action: 'edit-files' },
	'/p/[repo]/pending': { kind: 'project', action: 'edit' },
	'/p/[repo]/edits': { kind: 'project', action: 'merge' },
	'/p/[repo]/edits/merge': { kind: 'project', action: 'merge' },
	'/p/[repo]/sync': { kind: 'project', action: 'view' }
};
