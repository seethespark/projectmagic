import { formatId, parseId } from '#lib/core/ids.ts';
import { TENANT_ROLES, type ProjectRole, type TenantRole } from '#lib/core/access.ts';
import { lookupGithubUser } from '#lib/server/github-access.ts';
import {
	createInvitation,
	listMembers,
	removeMember,
	revokeInvitation,
	setJoinByGithub,
	setMemberRole,
	tenantInvitations
} from '#lib/server/members.ts';
import { revokeToken, teamTokens } from '#lib/server/access-tokens.ts';
import { emailPeopleOn, inviteByEmail, setEmailMembers } from '#lib/server/email-people.ts';
import { allProjects } from '#lib/server/projects.ts';
import { userClient } from '#lib/server/user-token.ts';
import { fail } from '@sveltejs/kit';
import { problem } from '#lib/core/problem.ts';
import { m } from '#lib/text.ts';
import type { Actions, PageServerLoad } from './$types';

const PROJECT_ROLES = ['viewer', 'editor', 'maintainer'];

export const load: PageServerLoad = async ({ locals }) => {
	const t = locals.tenant!;
	return {
		me: formatId('account', locals.user!.id),
		// Agents' tokens (PM41): an admin sees whose they are and may revoke them.
		tokens: (await teamTokens(t.id)) ?? [],
		members: (await listMembers(t.id)).map((p) => ({
			...p,
			userId: formatId('account', p.userId)
		})),
		invitations: (await tenantInvitations(t.id)).map((i) => ({
			...i,
			id: formatId('invitation', i.id),
			tenantId: formatId('tenant', i.tenantId)
		})),
		joinByGithub: t.joinByGithub,
		byEmail: (await emailPeopleOn()) ? { on: !!t.emailMembers } : null,
		managed: t.access === 'managed',
		projects: (await allProjects(t.id)).map((p) => ({
			id: formatId('project', p.id),
			name: p.name
		}))
	};
};

const role = (v: FormDataEntryValue | null): TenantRole | null =>
	(TENANT_ROLES as readonly string[]).includes(String(v)) ? (String(v) as TenantRole) : null;

export const actions: Actions = {
	tokenRevoke: async ({ locals, request }) => {
		const id = String((await request.formData()).get('token') ?? '');
		await revokeToken(locals.tenant!.id, locals.user!.id, id, null);
		return { done: m.access_revoked() };
	},
	role: async ({ locals, request }) => {
		const f = await request.formData();
		const r = role(f.get('role'));
		if (!r) return fail(400, { problem: problem('form.choose_role') });
		const res = await setMemberRole(
			locals.tenant!.id,
			locals.user!.id,
			parseId('account', f.get('user')) ?? '',
			r
		);
		return res.ok ? { done: m.members_done_role() } : fail(400, { problem: res.problem });
	},
	remove: async ({ locals, request }) => {
		const res = await removeMember(
			locals.tenant!.id,
			locals.user!.id,
			parseId('account', (await request.formData()).get('user')) ?? ''
		);
		return res.ok ? { done: m.members_done_removed() } : fail(400, { problem: res.problem });
	},
	invite: async ({ locals, request, url }) => {
		const f = await request.formData();
		const login = String(f.get('login') ?? '')
			.trim()
			.replace(/^@/, '');
		const r = role(f.get('role')) ?? 'member';
		const found = await lookupGithubUser(userClient(locals.user!.id), login).catch(() => null);
		if (!found)
			return fail(400, { problem: problem('github.no_such_user', { login: login || '-' }) });
		const projectRoles: Record<string, ProjectRole> = {};
		if (locals.tenant!.access === 'managed')
			for (const [k, v] of f.entries())
				if (k.startsWith('pr_') && PROJECT_ROLES.includes(String(v))) {
					const projectId = parseId('project', k.slice(3));
					if (projectId) projectRoles[projectId] = String(v) as ProjectRole;
				}
		const res = await createInvitation(locals.tenant!.id, locals.user!.id, found, r, projectRoles);
		if (!res.ok) return fail(400, { problem: res.problem });
		return {
			done: m.members_done_invited({ login: found.login }),
			link: `${url.origin}/invite/${res.token}`
		};
	},
	/** For people with no GitHub account (PM70). The link goes to them alone: whoever opens it is them. */
	inviteEmail: async ({ locals, request, url }) => {
		const f = await request.formData();
		const email = String(f.get('email') ?? '').trim();
		const roles: Record<string, ProjectRole> = {};
		for (const [k, v] of f.entries())
			if (k.startsWith('role_') && (v === 'viewer' || v === 'editor')) {
				const projectId = parseId('project', k.slice(5));
				if (projectId) roles[projectId] = v;
			}
		const res = await inviteByEmail(locals.tenant!, locals.user!.id, email, roles, url.origin);
		return res.ok
			? { done: m.members_done_emailed({ email }) }
			: fail(400, { problem: res.problem });
	},
	emailMembers: async ({ locals, request }) => {
		if (!(await emailPeopleOn())) return fail(400, { problem: problem('email.off') });
		const on = (await request.formData()).get('on') === 'on';
		await setEmailMembers(locals.tenant!.id, locals.user!.id, on);
		// The page is drawn again in this request, which read the team before it changed.
		locals.tenant!.emailMembers = on;
		return { done: m.members_done_saved() };
	},
	revoke: async ({ locals, request }) => {
		const ok = await revokeInvitation(
			locals.tenant!.id,
			locals.user!.id,
			parseId('invitation', (await request.formData()).get('id')) ?? ''
		);
		return ok
			? { done: m.members_done_withdrawn() }
			: fail(404, { problem: problem('invitation.not_open') });
	},
	github: async ({ locals, request }) => {
		const on = (await request.formData()).get('on') === 'on';
		await setJoinByGithub(locals.tenant!.id, locals.user!.id, on);
		return {
			done: on ? m.members_done_github_on() : m.members_done_github_off()
		};
	}
};
