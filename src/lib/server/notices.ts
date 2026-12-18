// What needs a person themselves, for their daily email (PM83): their own edits held by an expired
// GitHub sign-in, what has gone wrong in a team they run, and a new invitation. Each is also shown
// in the app; this is for people who haven't opened it.
import type { TenantProblem } from '#lib/core/ops.ts';
import { tenantProblems } from '#lib/core/ops.ts';
import type { Notice } from '#lib/core/email.ts';
import { db } from './db.ts';
import { snapshot } from './ops-view.ts';
import type { ProjectRow } from './projects.ts';

/** A sync that fails once usually works next time, so it is worth an email only after this long. */
const FAILING_MS = 6 * 3_600_000;

/** What a team's admins are told: its Health list (PM54), without a failure that may pass, or other
 * people's held edits, which only they can free. */
export async function teamProblems(
	tenantId: string,
	projects: ProjectRow[],
	now: number
): Promise<TenantProblem[]> {
	const snap = await snapshot(tenantId);
	const params = new Map(projects.map((p) => [`${p.owner}/${p.repo}`, p.param]));
	return tenantProblems(
		{
			...snap,
			projects: snap.projects.filter(
				(p) => p.failingSince && now - Date.parse(p.failingSince) >= FAILING_MS
			),
			heldEdits: []
		},
		// Projects over the plan stay so for months: that is for the Health list alone.
		{ paused: 0, repoParam: (owner, repo) => params.get(`${owner}/${repo}`) ?? repo }
	);
}

export const teamNotice = (p: TenantProblem, team: string, origin: string): Notice => ({
	title: `${team}: ${p.title}`,
	text: p.remedy,
	url: `${origin}${p.href ?? '/tenant'}`
});

/** The person's own batched edits that can't be saved until they sign in again, by project id. */
export async function heldEdits(userId: string): Promise<Map<string, number>> {
	const rows = await db()<{ project_id: string; n: number }[]>`
		select e.project_id, count(*)::int as n
		from pending_edit e join account u on u.account_id = e.account_id and u.deleted_at is null
		where e.account_id = ${userId} and e.deleted_at is null and e.conflict is null
			and u.github_id is not null
			and (u.refresh_token_enc is null or u.refresh_token_expires_at < now()
				or u.refresh_error is not null)
		group by e.project_id`;
	return new Map(rows.map((r) => [String(r.project_id), r.n]));
}

export function heldNotice(held: { project: ProjectRow; n: number }[], origin: string): Notice {
	const n = held.reduce((sum, h) => sum + h.n, 0);
	const where = held.map((h) => h.project.name).join(', ');
	return {
		title: `Sign in again to save your ${n === 1 ? 'edit' : `${n} edits`} in ${where}`,
		text: 'Your GitHub sign-in has expired, so what you changed is held and not yet in the repository.',
		url: `${origin}/auth/github?next=${encodeURIComponent(`/p/${held[0].project.param}`)}`
	};
}

/** Invitations since the day of the last daily email. Only the day is kept, so one made that day
 * before it was sent is mentioned a second time, rather than one made after it never. */
export async function newInvitations(
	githubId: string | null,
	since: string | null,
	origin: string
): Promise<Notice[]> {
	const rows = await db()<{ name: string }[]>`
		select t.name from invitation i join tenant t on t.tenant_id = i.tenant_id and t.deleted_at is null
		where i.deleted_at is null and i.github_id = ${githubId} and t.status <> 'deleted' and i.accepted_at is null
			and i.revoked_at is null and i.expires_at > now()
			and (${since}::date is null or i.created_at >= ${since}::date)
		order by i.created_at`;
	return rows.map((r) => ({
		title: `You are invited to join ${r.name}`,
		text: 'Accept it on the Welcome page.',
		url: `${origin}/welcome`
	}));
}
