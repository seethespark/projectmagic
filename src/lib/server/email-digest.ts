// The daily digest by email (PM44): the Slack digest's content (PM39), for each person who confirmed
// an address, across every team they are in. It covers only what they can open: the same check as the
// Overview, made when it is sent, so someone who lost access yesterday hears nothing today. Above it
// comes what needs that person themselves (PM83), which is sent even when no item waits.
import { visibleProjects } from '#lib/core/access.ts';
import { digestEmail, type Notice } from '#lib/core/email.ts';
import type { DigestProject } from '#lib/core/evidence.ts';
import type { TenantProblem } from '#lib/core/ops.ts';
import { db } from './db.ts';
import { projectDigest } from './digest.ts';
import { emailLink, refusedAddress } from './email.ts';
import { heldEdits, heldNotice, newInvitations, teamNotice, teamProblems } from './notices.ts';
import { failed, missingSchema } from './ops.ts';
import { EmailRefused, emailOn, sendEmail } from './postmark.ts';
import { allProjects, type ProjectRow } from './projects.ts';
import { tenantsOf } from './tenants.ts';
import { sessionUser } from './users.ts';

/** How long one run may spend, as the cron has 300 s for everything. Whoever is left is first tomorrow. */
const BUDGET_MS = 60_000;
/** Failures in a row that aren't an address's fault before giving up: the token or Postmark is bad. */
const GIVE_UP = 3;

/** What needs the person is extra: if it can't be read, that is recorded and the rest still goes. */
const without =
	<T>(nothing: T) =>
	async (e: unknown): Promise<T> => {
		await failed('email', { trigger: 'digest' }, e);
		return nothing;
	};

export async function sendEmailDigests(
	now = Date.now()
): Promise<{ sent: number; failed: number; left: number }> {
	const out = { sent: 0, failed: 0, left: 0 };
	if (!emailOn()) return out;
	let due: { user_id: string; email: string; origin: string; last: string | null }[];
	try {
		due = await db()`
			select e.user_id, e.email, e.origin, e.digest_sent_on::text as last
			from user_email e join app_user u on u.id = e.user_id
			where e.email is not null and e.origin is not null and e.confirmed_at is not null and e.digest
				and u.disabled_at is null and (e.digest_sent_on is null or e.digest_sent_on < current_date)
			order by e.digest_sent_on nulls first, e.user_id`;
	} catch (e) {
		if (missingSchema(e)) return out;
		throw e;
	}

	// People share teams and projects, so each is read once a run.
	const projectsOf = new Map<string, Promise<ProjectRow[]>>();
	const digests = new Map<string, Promise<DigestProject | null>>();
	const problems = new Map<string, Promise<TenantProblem[]>>();
	const once = <T>(m: Map<string, Promise<T>>, k: string, load: () => Promise<T>) => {
		const had = m.get(k);
		if (had) return had;
		const p = load();
		m.set(k, p);
		// A failure is this person's only: the next one reads it afresh.
		p.catch(() => m.delete(k));
		return p;
	};

	const started = Date.now();
	let bad = 0;
	for (const [n, r] of due.entries()) {
		if (bad >= GIVE_UP || Date.now() - started > BUDGET_MS) {
			out.left = due.length - n;
			break;
		}
		const userId = String(r.user_id);
		// Claimed first, so that two runs at once can't both send it, and given back if it fails.
		const [mine] = await db()`
			update user_email set digest_sent_on = current_date
			where user_id = ${userId} and email = ${r.email} and confirmed_at is not null and digest
				and (digest_sent_on is null or digest_sent_on < current_date)
			returning user_id`;
		if (!mine) continue;
		try {
			const found = await sessionUser(userId);
			const projects: DigestProject[] = [];
			const held = await heldEdits(userId).catch(without(new Map<string, number>()));
			const mineHeld: { project: ProjectRow; n: number }[] = [];
			const notices: Notice[] = [];
			for (const tenant of found ? await tenantsOf(userId) : []) {
				const all = await once(projectsOf, tenant.id, () => allProjects(tenant.id));
				const ctx = { tenant, memberships: found!.memberships };
				if (tenant.role === 'admin' && tenant.status === 'active') {
					const wrong = await once(problems, tenant.id, () =>
						teamProblems(tenant.id, all, now).catch(async (e) => {
							await failed('email', { tenantId: tenant.id, trigger: 'digest' }, e);
							return [];
						})
					);
					notices.push(...wrong.map((w) => teamNotice(w, tenant.name, r.origin)));
				}
				for (const p of visibleProjects(found!.user, all, ctx)) {
					const n = held.get(p.id);
					if (n) mineHeld.push({ project: p, n });
					const d = await once(digests, `${r.origin} ${p.id}`, () =>
						// One that can't be read is left out, and recorded once: the rest still goes.
						projectDigest(p, r.origin, now).catch(async (e) => {
							await failed('email', { projectId: p.id, tenantId: tenant.id, trigger: 'digest' }, e);
							return null;
						})
					);
					if (d) projects.push(d);
				}
			}
			if (mineHeld.length) notices.unshift(heldNotice(mineHeld, r.origin));
			if (found)
				notices.push(
					...(await newInvitations(found.user.githubId, r.last, r.origin).catch(without([])))
				);
			const unsubscribe = emailLink('unsubscribe', r.origin, userId, r.email);
			const email = digestEmail(
				projects,
				{ settings: `${r.origin}/settings#email`, unsubscribe },
				notices
			);
			if (email) {
				await sendEmail(r.email, email, unsubscribe);
				out.sent++;
			}
			bad = 0;
		} catch (e) {
			out.failed++;
			if (e instanceof EmailRefused && e.address) {
				await refusedAddress(userId, r.email);
				continue;
			}
			bad++;
			await db()`update user_email set digest_sent_on = ${r.last}::date where user_id = ${userId}`;
			await failed('email', { trigger: 'digest' }, e);
		}
	}
	return out;
}
