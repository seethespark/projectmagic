// Whether the App may approve a project's edits (PM71, spec §10.2a), who turned that on, and the
// records it depends on. The rules are in core/approve.ts and the calls to GitHub in approve.ts.
import { can } from '#lib/core/access.ts';
import type { Approver } from './approve.ts';
import { withdraw } from './approve.ts';
import { db } from './db.ts';
import { installationClient } from './github-app.ts';
import type { GitHubClient } from './github-client.ts';
import { failed, missingSchema } from './ops.ts';
import type { ProjectRow } from './projects.ts';
import { audit, tenantsOf } from './tenants.ts';
import { userClient } from './user-token.ts';
import { membershipsOf, userById } from './users.ts';
import { sayCode } from '#lib/text.ts';

export interface ApproveSetting {
	on: boolean;
	by: string | null;
	at: string | null;
	/** False before migration 018: it can't be turned on yet. */
	available: boolean;
}

/** On only in the team that turned it on: a project that moved to another team has it off. */
export async function approveSetting(projectId: string): Promise<ApproveSetting> {
	try {
		const [r] = await db()<{ at: Date | null; login: string | null }[]>`
			select p.approve_edits_at as at, coalesce(u.github_login, u.name) as login from project p
			left join app_user u on u.id = p.approve_edits_by
			where p.id = ${projectId} and p.approve_edits_tenant = p.tenant_id`;
		return {
			on: !!r?.at,
			by: r?.login ?? null,
			at: r?.at?.toISOString() ?? null,
			available: true
		};
	} catch (e) {
		if (!missingSchema(e)) throw e;
		return { on: false, by: null, at: null, available: false };
	}
}

/** Turns it on, for an admin of the repository on GitHub: it answers a review their team asked for.
 * Turning it off needs only the route's own check. */
export async function setApprove(
	userId: string,
	project: ProjectRow,
	on: boolean
): Promise<{ ok: true } | { ok: false; reason: string }> {
	if (!(await approveSetting(project.id)).available)
		return { ok: false, reason: sayCode('feature.needs_migration', { migration: '018' }) };
	if (on) {
		const r = await userClient(userId).send<{ permissions?: { admin?: boolean } }>(
			'GET',
			`/repos/${encodeURIComponent(project.owner)}/${encodeURIComponent(project.repo)}`
		);
		if (r.status !== 200 || r.body.permissions?.admin !== true)
			return {
				ok: false,
				reason: sayCode('approve.needs_repo_admin', { repo: `${project.owner}/${project.repo}` })
			};
	}
	await db()`update project set approve_edits_at = ${on ? new Date() : null},
		approve_edits_by = ${on ? userId : null}, approve_edits_tenant = ${on ? project.tenantId : null}
		where id = ${project.id}`;
	await audit(project.tenantId, userId, 'edits.approve', `project:${project.id}`, { on });
	return { ok: true };
}

/** Whether a person may do something in the project now, decided as for any request. */
export async function mayNow(
	userId: string,
	project: ProjectRow,
	action: 'edit' | 'accept'
): Promise<boolean> {
	const [user, tenants, memberships] = await Promise.all([
		userById(userId),
		tenantsOf(userId),
		membershipsOf(userId)
	]);
	const tenant = tenants.find((t) => t.id === project.tenantId) ?? null;
	return can(user, action, { tenant, project, memberships });
}

/** What an edit needs to be approved by the App, or null where that is off. `people` are those whose
 * edits are being made, or who is merging, read once they are known. */
export async function approverFor(
	project: ProjectRow,
	people: () => string[]
): Promise<Approver | null> {
	return (await approveSetting(project.id)).on ? checkerFor(project, people) : null;
}

/** The checks themselves, whether or not the App may approve: it also makes them before it merges for
 * someone with no GitHub account (PM70). */
export function checkerFor(project: ProjectRow, people: () => string[]): Approver {
	return {
		app: installationClient(project.installationId),
		async allowed(pr, shas) {
			// The approval covers the whole pull request, so also those whose edits it already holds, some
			// perhaps from an earlier pull request closed without merging. One
			// with no person, from a rule or a deleted account, can't be checked.
			const held = await db()<{ user_id: string | null; accepts: boolean }[]>`
				select user_id, bool_or(op = 'accept') as accepts from edit_log
				where project_id = ${project.id} and error is null
					and (pr_number = ${pr} or commit_oid in ${db()(shas)})
				group by user_id`;
			if (held.some((h) => h.user_id === null)) return false;
			const ids = new Set([...people(), ...held.map((h) => String(h.user_id))]);
			// An acceptance also needs its author to be someone who may still accept (PM70).
			const accepted = new Set(held.filter((h) => h.accepts).map((h) => String(h.user_id)));
			const all = await Promise.all(
				[...ids].map((id) => mayNow(id, project, accepted.has(id) ? 'accept' : 'edit'))
			);
			return all.length > 0 && all.every(Boolean);
		},
		async ours(shas) {
			if (!shas.length) return [];
			const rows = await db()<{ oid: string }[]>`
				select oid from edit_commit where project_id = ${project.id} and oid in ${db()(shas)}
				union select commit_oid from edit_log where project_id = ${project.id} and error is null
					and user_id is not null
					and commit_oid in ${db()(shas)}`;
			return rows.map((r) => r.oid);
		},
		async mark(pr, standing) {
			// Without the note there is no approval, so this one may fail the attempt.
			if (standing)
				await db()`update project set approving_pr = ${pr}, approving_at = now() where id = ${project.id}`;
			// A note that can't be cleared only costs the next sync a look.
			else
				await db()`update project set approving_pr = null, approving_at = null
					where id = ${project.id} and approving_pr = ${pr}`.catch((e) =>
					failed('edits state', { projectId: project.id }, e)
				);
		}
	};
}

/** Records a commit Project Magic made for a person. The edit still counts if this fails: it then waits for a
 * person, because an unrecorded commit is never approved. */
export async function recordCommit(projectId: string, sha: string): Promise<void> {
	try {
		await db()`insert into edit_commit (project_id, oid) values (${projectId}, ${sha}) on conflict do nothing`;
	} catch (e) {
		if (!missingSchema(e)) await failed('edit commit', { projectId }, e);
	}
}

/** After a sync: withdraws an approval a dead request left, and clears the notice about an edits pull
 * request that was merged or closed on GitHub. */
export async function settleEdits(
	gh: GitHubClient,
	p: { id: string; owner: string; repo: string }
): Promise<void> {
	const repo = `/repos/${encodeURIComponent(p.owner)}/${encodeURIComponent(p.repo)}`;
	try {
		// Two minutes: a younger one may be a merge still under way.
		const [left] = await db()<{ pr: number }[]>`select approving_pr as pr from project
			where id = ${p.id} and approving_pr is not null and approving_at < now() - interval '2 minutes'`;
		const settled = async (pr: number) => {
			if (await withdraw(gh, repo, pr)) return true;
			// Nothing more can be merged on the strength of it once the pull request is closed.
			const r = await gh.send<{ state: string }>('GET', `${repo}/pulls/${pr}`);
			return r.status === 200 && r.body.state === 'closed';
		};
		if (left && (await settled(left.pr)))
			await db()`update project set approving_pr = null, approving_at = null
				where id = ${p.id} and approving_pr = ${left.pr} and approving_at < now() - interval '2 minutes'`;
	} catch (e) {
		if (!missingSchema(e)) throw e;
	}
	const [row] = await db()<{ pr: number }[]>`
		select edit_pr as pr from project where id = ${p.id} and edit_pr is not null`;
	if (!row) return;
	const pr = await gh.send<{ state: string }>('GET', `${repo}/pulls/${row.pr}`);
	if (pr.status === 200 && pr.body.state === 'closed')
		await db()`update project set edit_state = null, edit_detail = null, edit_pr = null
			where id = ${p.id} and edit_pr = ${row.pr}`;
}
