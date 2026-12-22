// Project Magic's own health (EP2, spec §22): the pure part. What the server records is gathered
// into a snapshot, and the rules here decide what needs a platform admin's attention, how to fix
// it, and which of those are worth an alert. The Operations tab and the alerts read the same list,
// so a problem on the screen and a problem in Slack are the same problem.

import { m } from '#lib/text.ts';

/** A message, with the parts that differ between occurrences of the same fault taken out. */
export function normaliseMessage(message: string): string {
	return message
		.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<id>')
		.replace(/\b[0-9a-f]{12,40}\b/gi, '<sha>')
		.replace(/"[^"]{0,200}"|'[^']{0,200}'/g, '<str>')
		.replace(/\d+/g, '<n>')
		.replace(/\s+/g, ' ')
		.trim()
		.slice(0, 300);
}

/** FNV-1a, 32 bits, as hex: short, stable and good enough to group errors. */
function fnv(text: string): string {
	let h = 0x811c9dc5;
	for (let i = 0; i < text.length; i++) {
		h ^= text.charCodeAt(i);
		h = Math.imul(h, 0x01000193);
	}
	return (h >>> 0).toString(16).padStart(8, '0');
}

/** Errors with the same source, route and normalised message are one group. */
export function fingerprint(source: string, route: string | null, message: string): string {
	return `${source}:${fnv(`${route ?? ''}|${normaliseMessage(message)}`)}`;
}

/** An error as one line of text, at most `max` characters. */
export function errorText(e: unknown, max = 2000): string {
	const s = e instanceof Error ? e.message || e.name : typeof e === 'string' ? e : String(e);
	return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

/** An error's text with the data values taken out, for anything recorded or logged (BUG20): the
 * standard keeps secrets and data values out of logs. What stays is what says where it went wrong. */
export function redact(text: string): string {
	return (
		// Cut first, above what is kept (8000), so the patterns never run over a huge input.
		text
			.slice(0, 16_000)
			// Postgres: `Key (lower(login_email))=(pat@x.test) already exists`, `Failing row contains (…)`.
			// Each alternative starts with a different character, so there is one way to match, and a run of
			// unclosed brackets can't make it backtrack.
			.replace(/(Key \((?:[^()]|\([^()]*\))*\)=)\((?:[^()]|\([^()]*\))*\)/g, '$1(…)')
			.replace(/(Failing row contains )\((?:[^()]|\([^()]*\))*\)/g, '$1(…)')
			.replace(/(invalid input (?:syntax|value) for (?:type )?[\w ]+: )"[^"]*"/g, '$1"…"')
			// Tokens and secrets: GitHub's, Slack's, a bearer token, long hex or base64 runs.
			.replace(/\b(gh[pousr]_|github_pat_)[A-Za-z0-9_]{10,}/g, '$1…')
			.replace(/\bxox[abposr]-[A-Za-z0-9-]{10,}/g, 'xox…')
			// Model providers' keys, and a secret written as `key=…` or `client_secret: …`: whatever comes before
			// the label is left alone rather than matched, which took quadratic time.
			.replace(/\bsk-[A-Za-z0-9_-]{16,}/g, 'sk-…')
			.replace(
				/(?<![A-Za-z0-9])(api[_-]?key|key|secret|password|token)(\s*[=:]\s*)[A-Za-z0-9._~+/=-]{16,}/gi,
				'$1$2…'
			)
			.replace(/\b(Bearer|token)\s+[A-Za-z0-9._~+/=-]{16,}/gi, '$1 …')
			.replace(/\b[A-Fa-f0-9]{40,}\b/g, (h) => `${h.slice(0, 7)}…`)
			// Email addresses, tried only from the start of a run, not from each character in it.
			.replace(/(?<![\w.+-])[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '…@…')
	);
}

/** Browser errors that aren't ours: extensions, and the harmless ResizeObserver warning. */
export function ignorableClientError(message: string, stack: string | null | undefined): boolean {
	return (
		/ResizeObserver loop|Script error\.?$|^Load failed$|NetworkError when attempting/i.test(
			message
		) || /(chrome|moz|safari(-web)?)-extension:\/\//.test(stack ?? '')
	);
}

/** GitHub's rate-limit headers, when a response carries them. */
export interface RateLimit {
	resource: string;
	remaining: number;
	limit: number;
	resetAt: string;
}

export function parseRateLimit(get: (name: string) => string | null): RateLimit | null {
	const remaining = Number(get('x-ratelimit-remaining'));
	const limit = Number(get('x-ratelimit-limit'));
	const reset = Number(get('x-ratelimit-reset'));
	if (!get('x-ratelimit-limit') || ![remaining, limit, reset].every(Number.isFinite)) return null;
	return {
		resource: get('x-ratelimit-resource') || 'core',
		remaining,
		limit,
		resetAt: new Date(reset * 1000).toISOString()
	};
}

/** How long to wait before trying a GitHub call again, or null not to. Status 0 is a network
 * failure or a timeout. Only calls that change nothing are retried, at most twice, and never for
 * longer than ten seconds: the function's time is short. */
export function retryDelay(r: {
	status: number;
	attempt: number;
	idempotent: boolean;
	retryAfter?: string | null;
	remaining?: string | null;
}): number | null {
	if (!r.idempotent || r.attempt >= 2) return null;
	if (r.status === 0 || r.status >= 500) return 500 * 3 ** r.attempt;
	if (r.status === 429 || r.status === 403) {
		// The primary limit resets on the hour: no use waiting here.
		if (r.remaining === '0') return null;
		const s = Number(r.retryAfter);
		if (r.retryAfter && Number.isFinite(s) && s <= 10) return Math.max(1000, s * 1000);
		return r.status === 429 ? 2000 : null;
	}
	return null;
}

/** Whether a GitHub error is the rate limit, from its status and message. */
export const isRateLimited = (message: string): boolean =>
	/rate limit|secondary rate|abuse detection/i.test(message);

/** The applied migrations against the ones this build ships. */
export function migrationDrift(
	applied: string[],
	shipped: string[]
): { missing: string[]; unknown: string[] } {
	const a = new Set(applied);
	const s = new Set(shipped);
	return {
		missing: shipped.filter((m) => !a.has(m)).sort(),
		unknown: applied.filter((m) => !s.has(m)).sort()
	};
}

export interface CronStep {
	step: string;
	ok: boolean;
	ms: number;
	error?: string;
	counts?: Record<string, number>;
	detail?: Record<string, unknown>;
}

export interface OpsSnapshot {
	now: number;
	/** The last cron run, or null if none is recorded. */
	cron: { startedAt: string; endedAt: string | null; ok: boolean | null; steps: CronStep[] } | null;
	/** Null when it couldn't be read; empty lists when all is well. */
	migrations: { missing: string[]; unknown: string[] } | null;
	/** Projects with something wrong with their sync. */
	projects: {
		id: string;
		installationId?: string;
		tenant: string;
		owner: string;
		repo: string;
		lastError: string | null;
		failingSince: string | null;
		failCount: number;
		syncStartedAt: string | null;
		missedWebhooks: number;
		deferredRuns: number;
	}[];
	installations: {
		id: string;
		tenant: string | null;
		account: string;
		suspendedAt: string | null;
		tokenError: string | null;
		createdAt: string;
	}[];
	heldEdits: {
		projectId: string;
		tenant: string;
		owner: string;
		repo: string;
		count: number;
		oldest: string;
		reason: 'claimed' | 'conflict' | 'reauth';
		login?: string | null;
	}[];
	digests: { tenantId: string; tenant: string; error: string; failedAt: string }[];
	budgets: { scope: string; resource: string; remaining: number; limit: number; resetAt: string }[];
	errors: {
		fingerprint: string;
		source: string;
		route: string | null;
		message: string;
		firstSeen: string;
		lastSeen: string;
		recent: number;
	}[];
	/** Background work that failed in the last day, by kind; syncs are counted per project above. */
	jobs: { kind: string; failed: number; lastError: string | null }[];
	webhooks: { badSignatures: number; failed: number };
}

export type Severity = 'critical' | 'warning';

/** Something a platform admin can do about a problem, posted to the Operations tab's actions. */
export interface Fix {
	action: string;
	label: string;
	params: Record<string, string>;
}

export interface Attention {
	key: string;
	severity: Severity;
	title: string;
	detail: string;
	/** What to do about it, in words. */
	remedy: string;
	href: string | null;
	fixes: Fix[];
	/** Worth an alert (PM55): bad enough, or lasted long enough. */
	alert: boolean;
}

const HOUR = 3_600_000;
/** A cron that hasn't started for this long has stopped (it runs daily). */
export const CRON_LATE_MS = 26 * HOUR;
/** A sync claimed for longer than this is presumed dead (sync-runner's STUCK_MS). */
export const STUCK_MS = 5 * 60_000;

/** A refresh this soon after the last sync is skipped (BUG19): any viewer can press it, and each sync
 * spends the installation's GitHub rate limit, which the whole team shares. */
export const REFRESH_GAP_MS = 60_000;
const age = (iso: string | null | undefined, now: number) =>
	iso ? now - Date.parse(iso) : Infinity;

/** What a sync error usually means, and what to do. */
export function syncRemedy(error: string | null): string {
	const e = error ?? '';
	if (isRateLimited(e)) return m.attention_remedy_rate_limit();
	if (/\b(401|403)\b|Bad credentials|Resource not accessible/i.test(e))
		return m.attention_remedy_refused();
	if (/\b404\b|Could not resolve to a Repository|NOT_FOUND/i.test(e))
		return m.attention_remedy_not_found();
	if (/timed? ?out|abort|ETIMEDOUT|ECONNRESET|fetch failed|\b5\d\d\b/i.test(e))
		return m.attention_remedy_slow();
	return m.attention_remedy_sync();
}

/** Everything that needs a platform admin's attention, most serious first. */
export function attention(s: OpsSnapshot): Attention[] {
	const out: Attention[] = [];
	const { now } = s;
	const proj = (p: { owner: string; repo: string; tenant: string }) =>
		`${p.owner}/${p.repo} (${p.tenant})`;

	// The cron (PM47).
	if (!s.cron)
		out.push({
			key: 'cron:never',
			severity: 'warning',
			title: m.attention_cron_never(),
			detail: m.attention_cron_never_detail(),
			remedy: m.attention_cron_never_remedy(),
			href: '/admin/ops#cron',
			fixes: [{ action: 'cron', label: m.attention_run_cron(), params: {} }],
			alert: true
		});
	else {
		if (age(s.cron.startedAt, now) > CRON_LATE_MS)
			out.push({
				key: 'cron:late',
				severity: 'critical',
				title: m.attention_cron_late(),
				detail: m.attention_cron_late_detail({
					hours: Math.round(age(s.cron.startedAt, now) / HOUR)
				}),
				remedy: m.attention_cron_late_remedy(),
				href: '/admin/ops#cron',
				fixes: [{ action: 'cron', label: m.attention_run_cron(), params: {} }],
				alert: true
			});
		const failed = s.cron.steps.filter((x) => !x.ok);
		if (failed.length)
			out.push({
				key: `cron:steps:${failed.map((f) => f.step).join(',')}`,
				severity: 'warning',
				title: m.attention_cron_steps({ count: failed.length }),
				detail: failed.map((f) => `${f.step}: ${f.error ?? m.attention_failed()}`).join(' · '),
				remedy: m.attention_cron_steps_remedy(),
				href: '/admin/ops#cron',
				fixes: [{ action: 'cron', label: m.attention_cron_run_again(), params: {} }],
				alert: true
			});
	}

	// Migrations (PM56).
	if (s.migrations?.missing.length)
		out.push({
			key: 'migrations',
			severity: 'critical',
			title: m.attention_migrations(),
			detail: m.attention_migrations_detail({ names: s.migrations.missing.join(', ') }),
			remedy: m.attention_migrations_remedy(),
			href: '/admin/ops#now',
			fixes: [],
			alert: true
		});

	// Installations (PM53, PM54).
	for (const i of s.installations) {
		if (i.tokenError)
			out.push({
				key: `token:${i.id}`,
				severity: 'critical',
				title: m.attention_token({ account: i.account }),
				detail: i.tokenError,
				remedy: m.attention_token_remedy(),
				href: '/admin/installations',
				fixes: [
					{ action: 'checkToken', label: m.attention_check_again(), params: { installation: i.id } }
				],
				alert: true
			});
		else if (i.suspendedAt)
			out.push({
				key: `suspended:${i.id}`,
				severity: 'warning',
				title: m.attention_suspended({ account: i.account }),
				detail: i.tenant
					? m.attention_suspended_detail_tenant({ tenant: i.tenant })
					: m.attention_suspended_detail(),
				remedy: m.attention_suspended_remedy(),
				href: '/admin/installations',
				fixes: [],
				alert: false
			});
		else if (!i.tenant && age(i.createdAt, now) > 7 * 24 * HOUR)
			out.push({
				key: `unclaimed:${i.id}`,
				severity: 'warning',
				title: m.attention_unclaimed({ account: i.account }),
				detail: m.attention_unclaimed_detail(),
				remedy: m.attention_unclaimed_remedy(),
				href: '/admin/installations',
				fixes: [],
				alert: false
			});
	}

	// Projects (PM50, PM52). A project whose installation's token is refused fails for that reason,
	// which is already listed once for the installation.
	const refused = new Set(s.installations.filter((i) => i.tokenError).map((i) => i.id));
	for (const p of s.projects) {
		const sync = { action: 'sync', label: m.attention_sync_now(), params: { project: p.id } };
		if (p.syncStartedAt && age(p.syncStartedAt, now) > STUCK_MS)
			out.push({
				key: `stuck:${p.id}`,
				severity: 'warning',
				title: m.attention_stuck({ project: proj(p) }),
				detail: m.attention_stuck_detail({
					minutes: Math.round(age(p.syncStartedAt, now) / 60_000)
				}),
				remedy: m.attention_stuck_remedy(),
				href: `/admin/ops/project/${p.id}`,
				fixes: [
					{ action: 'unstick', label: m.attention_clear_and_sync(), params: { project: p.id } }
				],
				alert: age(p.syncStartedAt, now) > 30 * 60_000
			});
		if (p.failCount > 0 && !(p.installationId && refused.has(p.installationId)))
			out.push({
				key: `sync:${p.id}`,
				severity: age(p.failingSince, now) > HOUR ? 'critical' : 'warning',
				title: m.attention_sync_fails({ project: proj(p) }),
				detail: m.attention_sync_fails_detail({
					count: p.failCount,
					since: p.failingSince?.slice(0, 16).replace('T', ' ') ?? '?',
					error: p.lastError ?? m.attention_no_message()
				}),
				remedy: syncRemedy(p.lastError),
				href: `/admin/ops/project/${p.id}`,
				fixes: [sync],
				alert: age(p.failingSince, now) > HOUR
			});
		if (p.missedWebhooks > 0)
			out.push({
				key: `missed:${p.id}`,
				severity: 'warning',
				title: m.attention_missed({ project: proj(p) }),
				detail: m.attention_missed_detail({ count: p.missedWebhooks }),
				remedy: m.attention_missed_remedy(),
				href: `/admin/ops/project/${p.id}`,
				fixes: [],
				alert: true
			});
		if (p.deferredRuns >= 3)
			out.push({
				key: `deferred:${p.id}`,
				severity: 'warning',
				title: m.attention_deferred({ project: proj(p), runs: p.deferredRuns }),
				detail: m.attention_deferred_detail(),
				remedy: m.attention_deferred_remedy(),
				href: `/admin/ops/project/${p.id}`,
				fixes: [sync],
				alert: false
			});
	}

	// Edits held back (PM54).
	for (const h of s.heldEdits) {
		const where = proj(h);
		if (h.reason === 'claimed' && age(h.oldest, now) > 10 * 60_000)
			out.push({
				key: `claimed:${h.projectId}`,
				severity: 'warning',
				title: m.attention_claimed({ count: h.count, where }),
				detail: m.attention_claimed_detail({ minutes: Math.round(age(h.oldest, now) / 60_000) }),
				remedy: m.attention_claimed_remedy(),
				href: `/admin/ops/project/${h.projectId}`,
				fixes: [
					{ action: 'release', label: m.attention_release(), params: { project: h.projectId } }
				],
				alert: age(h.oldest, now) > 30 * 60_000
			});
		else if (h.reason === 'reauth')
			out.push({
				key: `reauth:${h.projectId}:${h.login ?? ''}`,
				severity: 'warning',
				title: m.attention_reauth({
					count: h.count,
					where,
					who: h.login ?? m.attention_their_author()
				}),
				detail: m.attention_reauth_detail(),
				remedy: m.attention_reauth_remedy({ who: h.login ?? m.attention_them() }),
				href: `/admin/ops/project/${h.projectId}`,
				fixes: [],
				alert: false
			});
	}

	// Digests (PM54).
	for (const d of s.digests)
		out.push({
			key: `digest:${d.tenantId}`,
			severity: 'warning',
			title: m.attention_digest({ tenant: d.tenant }),
			detail: d.error,
			remedy: m.attention_digest_remedy(),
			href: `/admin/tenants/${d.tenantId}`,
			fixes: [
				{ action: 'digest', label: m.attention_send_again(), params: { tenant: d.tenantId } }
			],
			alert: true
		});

	// GitHub's budget (PM53).
	for (const b of s.budgets) {
		if (!b.limit || b.remaining / b.limit >= 0.2 || Date.parse(b.resetAt) < now) continue;
		out.push({
			key: `budget:${b.scope}:${b.resource}`,
			severity: b.remaining / b.limit < 0.1 ? 'critical' : 'warning',
			title: m.attention_budget({ scope: b.scope, resource: b.resource }),
			detail: m.attention_budget_detail({
				remaining: b.remaining,
				limit: b.limit,
				time: b.resetAt.slice(11, 16)
			}),
			remedy: m.attention_budget_remedy(),
			href: '/admin/ops#github',
			fixes: [],
			alert: b.remaining / b.limit < 0.1
		});
	}

	// Errors (PM48).
	for (const e of s.errors) {
		if (!e.recent) continue;
		const fresh = age(e.firstSeen, now) < 24 * HOUR;
		out.push({
			key: `error:${e.fingerprint}`,
			severity: 'warning',
			title: errorTitle(fresh, e.route, e.recent),
			detail: e.message,
			remedy: m.attention_error_remedy(),
			href: `/admin/ops/errors/${encodeURIComponent(e.fingerprint)}`,
			fixes: [
				{ action: 'resolve', label: m.attention_resolve(), params: { fingerprint: e.fingerprint } }
			],
			alert: fresh
		});
	}

	// Other background work (PM49). A failing digest is listed per tenant above.
	for (const j of s.jobs) {
		if (!j.failed || (j.kind === 'digest' && s.digests.length)) continue;
		out.push({
			key: `job:${j.kind}`,
			severity: 'warning',
			title: m.attention_job({ count: j.failed, kind: j.kind }),
			detail: j.lastError ?? '',
			remedy: JOB_REMEDY[j.kind]?.() ?? m.attention_job_remedy(),
			href: `/admin/ops/jobs?kind=${encodeURIComponent(j.kind)}`,
			fixes: [{ action: 'dismiss', label: m.attention_dismiss(), params: { kind: j.kind } }],
			alert: ALERT_JOBS.has(j.kind) || j.failed >= 5
		});
	}

	// Webhooks (PM52).
	if (s.webhooks.badSignatures >= 3)
		out.push({
			key: 'webhook:signature',
			severity: 'critical',
			title: m.attention_signature({ count: s.webhooks.badSignatures }),
			detail: m.attention_signature_detail(),
			remedy: m.attention_signature_remedy(),
			href: '/admin/ops/webhooks',
			fixes: [],
			alert: true
		});
	if (s.webhooks.failed > 0)
		out.push({
			key: 'webhook:failed',
			severity: 'warning',
			title: m.attention_webhook({ count: s.webhooks.failed }),
			detail: m.attention_webhook_detail(),
			remedy: m.attention_webhook_remedy(),
			href: '/admin/ops/webhooks',
			fixes: [],
			alert: s.webhooks.failed >= 3
		});

	const rank = (a: Attention) => (a.severity === 'critical' ? 0 : 1);
	return out.sort((a, b) => rank(a) - rank(b));
}

const ALERT_JOBS = new Set(['billing', 'purge', 'project list']);
const JOB_REMEDY: Record<string, () => string> = {
	inference: m.attention_job_inference,
	ask: m.attention_job_ask,
	billing: m.attention_job_billing,
	purge: m.attention_job_purge,
	'project list': m.attention_job_project_list,
	'set up repository': m.attention_job_set_up_repository,
	slack: m.attention_job_slack,
	'slack signature': m.attention_job_slack_signature,
	'pr comment': m.attention_job_pr_comment,
	'pending save': m.attention_job_pending_save,
	delivery: m.attention_job_delivery,
	digest: m.attention_job_digest,
	'github access': m.attention_job_github_access,
	'github roles': m.attention_job_github_roles
};

/** An error's line in the list. */
function errorTitle(fresh: boolean, route: string | null, count: number): string {
	if (fresh)
		return route ? m.attention_error_new_on({ route, count }) : m.attention_error_new({ count });
	return route ? m.attention_error_on({ route, count }) : m.attention_error({ count });
}

/** The alert conditions that start and stop, given the ones already open (PM55). */
export function alertChanges(
	open: string[],
	current: Attention[]
): { opened: Attention[]; closed: string[] } {
	const now = new Set(current.filter((a) => a.alert).map((a) => a.key));
	return {
		opened: current.filter((a) => a.alert && !open.includes(a.key)),
		closed: open.filter((k) => !now.has(k))
	};
}

/** A Slack message for alerts that start and stop. */
export function alertMessage(
	opened: Attention[],
	closed: { key: string; title: string }[],
	origin: string
): { text: string } | null {
	if (!opened.length && !closed.length) return null;
	const lines = [
		...opened.map(
			(a) =>
				`${a.severity === 'critical' ? ':red_circle:' : ':warning:'} *${a.title}*\n${a.detail}\n_${a.remedy}_${a.href ? `\n<${origin}${a.href}|${m.alert_open_link()}>` : ''}`
		),
		...closed.map((c) => `:white_check_mark: ${m.alert_cleared({ title: c.title })}`)
	];
	return { text: lines.join('\n\n') };
}

/** The daily summary: all is well, or what is open. */
export function summaryMessage(current: Attention[], origin: string): { text: string } {
	if (!current.length)
		return {
			text: `:white_check_mark: ${m.alert_all_well()} <${origin}/admin/ops|${m.alert_operations()}>`
		};
	const crit = current.filter((a) => a.severity === 'critical').length;
	return {
		text: [
			`${
				crit
					? m.alert_summary_critical({ count: current.length, critical: crit })
					: m.alert_summary({ count: current.length })
			} <${origin}/admin/ops|${m.alert_operations()}>`,
			...current.slice(0, 10).map((a) => `• ${a.title}`)
		].join('\n')
	};
}

/** The project banner's words for a failing sync (PM50). */
export function syncFailure(
	p: { lastError: string | null; failingSince: string | null; failCount: number },
	now = Date.now()
): string | null {
	if (!p.lastError) return null;
	if (p.failCount <= 1 || !p.failingSince) return m.sync_failed_once({ error: p.lastError });
	const hours = (now - Date.parse(p.failingSince)) / HOUR;
	const since =
		hours < 1
			? m.sync_minutes({ count: Math.max(1, Math.round(hours * 60)) })
			: hours < 48
				? m.sync_hours({ count: Math.round(hours) })
				: m.sync_days({ count: Math.round(hours / 24) });
	return m.sync_failed_row({ count: p.failCount, since, error: p.lastError });
}

/** A problem a tenant can put right themselves (PM54), from their own part of the snapshot. */
export interface TenantProblem {
	key: string;
	title: string;
	detail: string | null;
	remedy: string;
	href: string | null;
}

/** What a tenant's admins see under Health: their projects, installations, digest and people. Not
 * the platform's own problems, and no fix buttons; the remedy is theirs to carry out. */
export function tenantProblems(
	s: Pick<OpsSnapshot, 'now' | 'projects' | 'installations' | 'heldEdits' | 'digests'>,
	o: { paused: number; repoParam: (owner: string, repo: string) => string }
): TenantProblem[] {
	const out: TenantProblem[] = [];
	for (const i of s.installations) {
		if (i.tokenError)
			out.push({
				key: `token:${i.id}`,
				title: m.health_token({ account: i.account }),
				detail: i.tokenError,
				remedy: m.health_token_remedy(),
				href: '/tenant/installations'
			});
		else if (i.suspendedAt)
			out.push({
				key: `suspended:${i.id}`,
				title: m.attention_suspended({ account: i.account }),
				detail: null,
				remedy: m.health_suspended_remedy(),
				href: '/tenant/installations'
			});
	}
	// A project on a refused installation fails for that reason, listed once above.
	const refused = new Set(s.installations.filter((i) => i.tokenError).map((i) => i.id));
	for (const p of s.projects) {
		if (!p.failCount || (p.installationId && refused.has(p.installationId))) continue;
		out.push({
			key: `sync:${p.id}`,
			title: m.health_sync({ project: `${p.owner}/${p.repo}` }),
			detail: p.lastError,
			remedy: /\b(401|403|404)\b|NOT_FOUND|Could not resolve/i.test(p.lastError ?? '')
				? m.health_refused_remedy()
				: m.health_retry_remedy(),
			href: `/p/${o.repoParam(p.owner, p.repo)}`
		});
	}
	for (const h of s.heldEdits)
		if (h.reason === 'reauth')
			out.push({
				key: `reauth:${h.projectId}:${h.login ?? ''}`,
				title: m.attention_reauth({
					count: h.count,
					where: `${h.owner}/${h.repo}`,
					who: h.login ?? m.attention_their_author()
				}),
				detail: null,
				remedy: m.health_reauth_remedy({ who: h.login ?? m.attention_they() }),
				href: `/p/${o.repoParam(h.owner, h.repo)}`
			});
	for (const d of s.digests)
		out.push({
			key: `digest:${d.tenantId}`,
			title: m.health_digest(),
			detail: d.error,
			remedy: m.health_digest_remedy(),
			href: '/tenant/settings#slack'
		});
	if (o.paused)
		out.push({
			key: 'paused',
			title: m.health_paused({ count: o.paused }),
			detail: null,
			remedy: m.health_paused_remedy(),
			href: '/tenant/billing'
		});
	return out;
}
