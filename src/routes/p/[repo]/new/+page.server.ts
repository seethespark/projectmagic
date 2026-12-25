import { newTask, type NewTaskValues } from '#lib/core/task-edit.ts';
import { addTask } from '#lib/server/task-edits.ts';
import { bugsPosition } from '#lib/core/bugs.ts';
import { checkId, suggestId, type Op, type Position } from '#lib/core/splice.ts';
import { DEFAULT_TYPE, updateMeta } from '#lib/core/meta.ts';
import { asMessage, respond } from '#lib/server/edit-actions.ts';
import { edits } from '#lib/server/edits.ts';
import { settleEpic } from '#lib/server/epic-field.ts';
import { problems, readItemForm, type ItemFormValues } from '#lib/server/item-form.ts';
import { assigneesInUse, epicsInUse } from '#lib/server/item-view.ts';
import { epicChoices } from '#lib/server/cross.ts';
import { loadProjectState, neighbours, projectState } from '#lib/server/project-state.ts';
import { error, fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { errorBody } from '#lib/text.ts';

export const load: PageServerLoad = async ({ locals, params, url }) => {
	void params.repo; // a dependency, so moving between projects re-runs this load
	const s = await projectState({ locals, params });
	if (!s.hasBacklog) error(404, errorBody('project.no_backlog'));
	// Tasks from a Backlog.md folder have a form of their own (PM42 §6.3).
	if (s.readOnly) {
		if (!s.taskSetup) error(403, errorBody('item.read_only'));
		return { task: true as const };
	}
	// `?bug=1` starts a bug in the bugs file, with its own prefix (PM29).
	// Without a bugs file the bug goes in the backlog, with `Type: bug`.
	const bugs = url.searchParams.get('bug') === '1';
	const suggested = suggestId(bugs ? s.bugPrefix : s.newIdPrefix, s.usedIds);
	const values: ItemFormValues = {
		id: suggested,
		title: '',
		star: false,
		job: '',
		size: '',
		status: 'todo',
		waiting: '',
		type: bugs ? 'bug' : DEFAULT_TYPE,
		plan: '',
		branch: '',
		assignee: '',
		// From an epic's "Add an item to EP3 in …" (PM36): that epic, maybe another repository's.
		epic: (url.searchParams.get('epic') ?? '').replace(/\s+/g, ' ').trim().slice(0, 80),
		body: ''
	};
	// A backlog with no `##` sections has none to pick, and the merged Bugs section would be the
	// first (and default) one: offer the backlog itself, as -1, so a new item isn't a bug.
	const hasSection = s.sections.some((x) => !x.file);
	const listed = s.sections.map((x) => ({ index: x.index, title: x.titleText }));
	return {
		task: null,
		values,
		suggested,
		bugs,
		hasBugsFile: !!s.bugsFile,
		section:
			bugs && s.bugsFile
				? (s.sections.find((x) => x.file)?.index ?? 0)
				: Number(url.searchParams.get('section') ?? (hasSection ? 0 : -1)),
		sections: hasSection ? listed : [{ index: -1, title: 'Backlog' }, ...listed],
		assignees: assigneesInUse(s),
		epics: epicChoices(epicsInUse(s), await neighbours(locals), locals.project!.param),
		hasPlan: !!s.plan,
		jobs: [...new Set(s.items.map((i) => i.job).filter((j): j is string => !!j))].sort(),
		tasks: (s.plan?.tasks ?? [])
			.filter((t) => !t.superseded && !s.items.some((i) => i.id === t.number))
			.map((t) => ({ number: t.number, title: t.title.replace(/[*`]/g, '').slice(0, 80) }))
	};
};

export const actions: Actions = {
	default: async ({ locals, params, request }) => {
		const form = await request.formData();
		const s = await loadProjectState(locals.project!.id, {
			pending: await edits.batching(locals.user!, locals.project!)
		});
		if (s.readOnly) {
			const field = (name: string) => String(form.get(name) ?? '');
			const task: NewTaskValues = {
				title: field('title'),
				description: field('description'),
				assignees: field('assignees'),
				priority: field('priority'),
				labels: field('labels')
			};
			try {
				const result = await addTask(
					locals.user!,
					locals.project!,
					newTask(task),
					s.taskSetup,
					s.usedIds
				);
				return respond(result, `/p/${params.repo}/i/${encodeURIComponent(result.id)}`, { task });
			} catch (e) {
				return asMessage(e, { task });
			}
		}
		const v = readItemForm(form);
		const section = Number(form.get('section'));
		const at = form.get('at') === 'start' ? ('start' as const) : ('end' as const);
		const bad = problems(v) ?? checkId(v.id, s.usedIds);
		if (bad) return fail(400, { values: v, message: bad, reauth: false });
		// A name in the Epic field starts a new epic (PM1): declare it, then use its id.
		const epic = await settleEpic(locals.user!, locals.project!, s, v.epic).catch((e) => e);
		if (epic instanceof Error) return asMessage(epic, { values: v });
		if ('message' in epic) return fail(400, { values: v, message: epic.message, reauth: false });
		// The Bugs section is bugs.md, which has no place of its own for it: next to its bugs (PM29).
		const file = s.sections[section]?.file ?? null;
		const to: Position = file
			? (bugsPosition(s.items, at) ?? { section: 0, at })
			: { section: s.sections[section] ? section : 0, at };
		const op: Op = {
			op: 'add',
			item: {
				id: v.id,
				title: v.title,
				star: v.star,
				job: v.job || null,
				meta: [
					...updateMeta([], {
						status: v.status,
						size: v.size,
						branch: v.branch,
						plan: v.plan ? v.plan.split(',') : [],
						waiting: v.waiting,
						// The bugs file needs no Type: its items are bugs already (PM2); elsewhere
						// only a non-default type is written.
						// The bugs file implies 'bug', so only a different choice is written.
						...(v.type === (file ? 'bug' : DEFAULT_TYPE) ? {} : { type: v.type }),
						for: v.assignee,
						epic: epic.epic
					})
				],
				body: v.body
			},
			to
		};
		try {
			const result = await edits.edit(locals.user!, locals.project!, op, null, file);
			return respond(result, `/p/${params.repo}/i/${encodeURIComponent(v.id)}`, { values: v });
		} catch (e) {
			return asMessage(e, { values: v });
		}
	}
};
