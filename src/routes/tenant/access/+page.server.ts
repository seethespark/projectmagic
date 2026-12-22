import { formatId, parseId } from '#lib/core/ids.ts';
import { PROJECT_ROLES, type AccessMode, type ProjectRole } from '#lib/core/access.ts';
import { allProjects } from '#lib/server/projects.ts';
import { projectAccess, setAccessMode, setProjectRole } from '#lib/server/project-access.ts';
import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { m, sayCode } from '#lib/text.ts';

export const load: PageServerLoad = async ({ locals, url }) => {
	const t = locals.tenant!;
	const projects = await allProjects(t.id);
	const chosen =
		projects.find((p) => p.param === url.searchParams.get('project')) ?? projects[0] ?? null;
	return {
		access: t.access ?? 'github',
		defaultRole: t.defaultProjectRole ?? 'none',
		projects: projects.map((p) => ({
			id: formatId('project', p.id),
			name: p.name,
			param: p.param
		})),
		project: chosen && {
			id: formatId('project', chosen.id),
			name: chosen.name,
			param: chosen.param
		},
		members: chosen
			? (
					await projectAccess(
						t.id,
						chosen.id,
						t.access ?? 'github',
						t.defaultProjectRole ?? 'none',
						!!t.emailMembers
					)
				).map((p) => ({ ...p, userId: formatId('account', p.userId) }))
			: []
	};
};

export const actions: Actions = {
	mode: async ({ locals, request }) => {
		const f = await request.formData();
		const access = String(f.get('access')) as AccessMode;
		const def = String(f.get('default') ?? 'none');
		if (!['github', 'managed'].includes(access) || !['none', 'viewer', 'editor'].includes(def))
			return fail(400, { reason: sayCode('access.choose_mode') });
		await setAccessMode(
			locals.tenant!.id,
			locals.user!.id,
			access,
			def as 'none' | 'viewer' | 'editor'
		);
		return { done: m.saved() };
	},
	role: async ({ locals, request }) => {
		const f = await request.formData();
		// `editor+accept` is offered only for someone with no GitHub account (PM70).
		const [role, extra] = String(f.get('role')).split('+');
		if (![...PROJECT_ROLES, 'none', 'inherit'].includes(role))
			return fail(400, { reason: sayCode('form.choose_role') });
		const res = await setProjectRole(
			locals.tenant!.id,
			locals.user!.id,
			parseId('project', f.get('project')) ?? '',
			parseId('account', f.get('user')) ?? '',
			role as ProjectRole | 'none' | 'inherit',
			extra === 'accept'
		);
		return res.ok ? { done: m.saved() } : fail(400, { reason: res.reason });
	}
};
