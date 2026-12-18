// What waits on one person, for their daily email (PM44) and Slack message (PM43): the Overview's
// items in every project they can open, made when it is sent, so someone who lost access yesterday
// hears nothing today. Above them comes what needs that person themselves (PM83).
import { can, visibleProjects } from '#lib/core/access.ts';
import { formatId } from '#lib/core/ids.ts';
import type { Notice } from '#lib/core/email.ts';
import type { DigestProject } from '#lib/core/evidence.ts';
import type { TenantProblem } from '#lib/core/ops.ts';
import { projectDigest } from './digest.ts';
import { heldEdits, heldNotice, newInvitations, teamNotice, teamProblems } from './notices.ts';
import { failed } from './ops.ts';
import { allProjects, type ProjectRow } from './projects.ts';
import { tenantsOf } from './tenants.ts';
import { sessionUser } from './users.ts';

type Channel = 'email' | 'slack';

/** People share teams and projects, so each is read once a run. */
export class DigestReads {
	projects = new Map<string, Promise<ProjectRow[]>>();
	digests = new Map<string, Promise<DigestProject | null>>();
	problems = new Map<string, Promise<TenantProblem[]>>();

	once<T>(m: Map<string, Promise<T>>, k: string, load: () => Promise<T>): Promise<T> {
		const had = m.get(k);
		if (had) return had;
		const p = load();
		m.set(k, p);
		// A failure is this person's only: the next one reads it afresh.
		p.catch(() => m.delete(k));
		return p;
	}
}

export async function whatWaitsOn(
	userId: string,
	opts: {
		origin: string;
		/** The day of their last digest, for invitations made since. */
		last: string | null;
		channel: Channel;
		reads: DigestReads;
		now: number;
		/** Only these teams; every team they are in when unset. */
		tenants?: Set<string>;
	}
): Promise<{ projects: DigestProject[]; notices: Notice[] }> {
	const { origin, channel, reads, now } = opts;
	/** What needs the person is extra: if it can't be read, that is recorded and the rest still goes. */
	const without =
		<T>(nothing: T) =>
		async (e: unknown): Promise<T> => {
			await failed(channel, { trigger: 'digest' }, e);
			return nothing;
		};
	const found = await sessionUser(userId);
	const projects: DigestProject[] = [];
	const notices: Notice[] = [];
	if (!found) return { projects, notices };
	const held = await heldEdits(userId).catch(without(new Map<string, number>()));
	const mineHeld: { project: ProjectRow; n: number }[] = [];
	for (const tenant of await tenantsOf(userId)) {
		if (opts.tenants && !opts.tenants.has(tenant.id)) continue;
		const all = await reads.once(reads.projects, tenant.id, () => allProjects(tenant.id));
		const ctx = { tenant, memberships: found.memberships };
		if (tenant.role === 'admin' && tenant.status === 'active') {
			const wrong = await reads.once(reads.problems, tenant.id, () =>
				teamProblems(tenant.id, all, now).catch(async (e) => {
					await failed(channel, { tenantId: tenant.id, trigger: 'digest' }, e);
					return [];
				})
			);
			notices.push(...wrong.map((w) => teamNotice(w, tenant.name, origin)));
		}
		for (const p of visibleProjects(found.user, all, ctx)) {
			const n = held.get(p.id);
			if (n) mineHeld.push({ project: p, n });
			const d = await reads.once(reads.digests, `${origin} ${p.id}`, () =>
				// One that can't be read is left out, and recorded once: the rest still goes.
				projectDigest(p, origin, now).catch(async (e) => {
					await failed(channel, { projectId: p.id, tenantId: tenant.id, trigger: 'digest' }, e);
					return null;
				})
			);
			// A copy, as `d` is shared by everyone who can open the project.
			if (d)
				projects.push(
					can(found.user, 'accept', { ...ctx, project: p })
						? { ...d, accept: formatId('project', p.id) }
						: d
				);
		}
	}
	if (mineHeld.length) notices.unshift(heldNotice(mineHeld, origin));
	notices.push(
		...(await newInvitations(found.user.githubId, opts.last, origin).catch(without([])))
	);
	return { projects, notices };
}
