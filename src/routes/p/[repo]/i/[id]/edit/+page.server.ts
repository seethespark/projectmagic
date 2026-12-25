import { assigneeProblem, quoteAgentMentions } from '#lib/core/assignee.ts';
import { assigneesInUse, epicsInUse } from '#lib/server/item-view.ts';
import { settleEpic } from '#lib/server/epic-field.ts';
import { writtenName } from '#lib/core/by-email.ts';
import { bugsPosition } from '#lib/core/bugs.ts';
import { checkId, splice, type Op, type Position } from '#lib/core/splice.ts';
import { editChange, formValues, statusChange } from '#lib/core/edit-form.ts';
import {
	columnStatus,
	openedValues,
	taskChange,
	taskValues,
	type TaskInfo,
	type TaskValues
} from '#lib/core/task-edit.ts';
import { diffLines } from '#lib/core/diff.ts';
import { editTask, removeTask } from '#lib/server/task-edits.ts';
import type { ProjectState } from '#lib/core/state.ts';
import { updateMeta, type Status } from '#lib/core/meta.ts';
import { edits } from '#lib/server/edits.ts';
import { asMessage, conflictDiffs, respond, safeBack } from '#lib/server/edit-actions.ts';
import { problems, readBase, readItemForm } from '#lib/server/item-form.ts';
import { epicChoices } from '#lib/server/cross.ts';
import { loadProjectState, neighbours } from '#lib/server/project-state.ts';
import { error, fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { errorBody, say, sayCode } from '#lib/text.ts';

/**
 * The item as this person edits it: with the pending batch edits when theirs are batched too, and
 * as saved on main when their edit is saved at once, so it never carries someone else's unsaved
 * edit (PM25).
 */
async function context(locals: App.Locals, id: string) {
	const pending = await edits.batching(locals.user!, locals.project!);
	const s = await loadProjectState(locals.project!.id, { pending });
	const it = s.items.find((i) => i.id === id);
	if (!it) error(404, errorBody('item.not_found', { id }));
	return { s, it };
}

/** Marks a built or in review item going to done as an acceptance, for the record (PM68). */
const accepting = (it: { status: string }, status: string) =>
	status === 'done' && (it.status === 'built' || it.status === 'in review')
		? { accepted: true }
		: {};

export const load: PageServerLoad = async ({ locals, params }) => {
	void params.repo; // a dependency, so moving between projects re-runs this load
	const { s, it } = await context(locals, params.id);
	if (s.readOnly) {
		if (!it.task) error(403, errorBody('item.read_only'));
		return {
			task: { values: taskValues(it.task), base: it.task.blob, statuses: s.taskStatuses }
		};
	}
	const values = formValues(it);
	return {
		task: null,
		values,
		base: it.source,
		assignees: assigneesInUse(s),
		epics: epicChoices(epicsInUse(s), await neighbours(locals), locals.project!.param),
		hasPlan: !!s.plan,
		jobs: [...new Set(s.items.map((i) => i.job).filter((j): j is string => !!j))].sort(),
		tasks: (s.plan?.tasks ?? [])
			.filter((t) => !t.superseded)
			.map((t) => ({ number: t.number, title: t.title.replace(/[*`]/g, '').slice(0, 80) })),
		items: s.items.map((i) => ({ id: i.id, title: i.titleText, section: i.section })),
		// A backlog with no `##` sections has none to pick: offer the backlog itself, as the Add
		// page does (BUG13).
		sections: s.sections.some((x) => !x.file)
			? s.sections.map((x) => ({ index: x.index, title: x.titleText }))
			: [
					{ index: -1, title: 'Backlog' },
					...s.sections.map((x) => ({ index: x.index, title: x.titleText }))
				]
	};
};

/** A Board column's status, written as the team's own (PM42 §6.2). */
async function taskStatus(
	locals: App.Locals,
	s: ProjectState,
	it: { id: string; task: TaskInfo },
	form: FormData
) {
	const status = columnStatus(String(form.get('status') ?? ''), s.taskStatuses);
	if (!status) return fail(400, { message: sayCode('task.no_status'), reauth: false });
	try {
		const result = await editTask(locals.user!, locals.project!, {
			id: it.id,
			path: it.task.path,
			base: null,
			change: { status },
			allowOpen: form.get('allowOpen') === '1',
			statuses: s.taskStatuses
		});
		if (result.kind === 'open-criteria')
			return fail(409, {
				message: sayCode('task.open_criteria'),
				openCriteria: true,
				reauth: false
			});
		// Only a form's save has a base to differ from.
		if (result.kind === 'changed') throw new Error('A change with no base conflicted');
		return respond(result, safeBack(form.get('back'), `/p/${locals.project!.param}/board`));
	} catch (e) {
		return asMessage(e);
	}
}

/** Saving a Backlog.md task's form (PM42 §6). Only what the person changed is written. */
async function saveTask(
	locals: App.Locals,
	s: ProjectState,
	it: { id: string; task: TaskInfo },
	form: FormData,
	done: string
) {
	const read = (k: string) => String(form.get(k) ?? '');
	const values: TaskValues = {
		title: read('title'),
		status: read('status'),
		assignees: read('assignees'),
		priority: read('priority'),
		labels: read('labels'),
		body: read('body')
	};
	// What the form opened with, so another person's change to an untouched field is kept.
	const opened = openedValues(read('was')) ?? taskValues(it.task);
	const base = read('base');
	const back = { taskForm: { values, base } };
	try {
		const result = await editTask(locals.user!, locals.project!, {
			id: it.id,
			path: it.task.path,
			base,
			change: taskChange(opened, values),
			allowOpen: form.get('allowOpen') === '1',
			statuses: s.taskStatuses
		});
		if (result.kind === 'open-criteria')
			return fail(409, {
				...back,
				message: sayCode('task.open_criteria'),
				openCriteria: true,
				reauth: false
			});
		if (result.kind === 'changed')
			return fail(409, {
				// Keep mine resubmits against what is there now.
				taskForm: { values, base: result.blob },
				conflict: {
					theirs: result.was === null ? null : diffLines(result.was, result.theirs),
					mine: result.mine === null ? null : diffLines(result.theirs, result.mine)
				}
			});
		return respond(result, done, back);
	} catch (e) {
		return asMessage(e, back);
	}
}

export const actions: Actions = {
	save: async ({ locals, params, request }) => {
		const form = await request.formData();
		const found = await context(locals, params.id);
		if (found.it.task && found.s.readOnly)
			return saveTask(
				locals,
				found.s,
				{ id: found.it.id, task: found.it.task },
				form,
				`/p/${params.repo}/i/${encodeURIComponent(found.it.id)}`
			);
		const v = readItemForm(form);
		const base = readBase(form);
		const { s, it } = found;
		const bad = problems(v) ?? (v.id !== it.id ? checkId(v.id, s.usedIds) : null);
		if (bad) return fail(400, { values: v, base, message: bad, reauth: false });

		// A name in the Epic field starts a new epic (PM1): declare it, then use its id.
		const epic = await settleEpic(locals.user!, locals.project!, s, v.epic).catch((e) => e);
		if (epic instanceof Error) return asMessage(epic, { values: v, base });
		if ('message' in epic)
			return fail(400, { values: v, base, message: epic.message, reauth: false });
		v.epic = epic.epic;

		const op: Op = {
			op: 'edit',
			id: it.id,
			change: editChange(it, v),
			...accepting(it, v.status)
		};
		try {
			const result = await edits.edit(locals.user!, locals.project!, op, base, it.file, it.source);
			if (result.kind === 'conflict') {
				// What this edit would make of the item: the change applied to what the form opened.
				const mine = base ? splice(base, op) : '';
				return fail(409, {
					values: v,
					// Keep mine resubmits against what is there now.
					base: result.theirs ?? '',
					conflict: conflictDiffs(base, result.theirs, mine)
				});
			}
			return respond(result, `/p/${params.repo}/i/${encodeURIComponent(v.id)}`, {
				values: v,
				base
			});
		} catch (e) {
			return asMessage(e, { values: v, base });
		}
	},

	move: async ({ locals, params, request }) => {
		const form = await request.formData();
		const [where, target] = String(form.get('to') ?? '').split(':');
		const { s, it } = await context(locals, params.id);
		// Each file keeps its own items (PM29): a move stays inside the one the item is in.
		const targetFile =
			where === 'before' || where === 'after'
				? (s.items.find((i) => i.id === target)?.file ?? null)
				: (s.sections[Number(target)]?.file ?? null);
		if (targetFile !== it.file)
			return fail(400, {
				message: it.file
					? `A bug stays in ${it.file}: move it among the bugs.`
					: 'An item can’t move into the bugs file: change its Type instead.',
				reauth: false
			});
		let to: Position =
			where === 'before'
				? { before: target }
				: where === 'after'
					? { after: target }
					: {
							// The synthetic -1 "Backlog" of a sectionless backlog means its section 0, as on the Add page (BUG13).
							section: s.sections[Number(target)] ? Number(target) : 0,
							at: where === 'start' ? ('start' as const) : ('end' as const)
						};
		if ('section' in to && it.file)
			to = bugsPosition(s.items, to.at, it.id) ?? { section: 0, at: to.at };
		try {
			const result = await edits.edit(
				locals.user!,
				locals.project!,
				{ op: 'move', id: params.id, to },
				null,
				it.file
			);
			return respond(result, `/p/${params.repo}`);
		} catch (e) {
			return asMessage(e);
		}
	},

	// The Board's drag into another column (PM27) and the Accept buttons (PM10): only the status, and
	// the waiting reason. `back` is where to go afterwards.
	status: async ({ locals, params, request }) => {
		const form = await request.formData();
		const found = await context(locals, params.id);
		if (found.it.task && found.s.readOnly)
			return taskStatus(locals, found.s, { id: found.it.id, task: found.it.task }, form);
		const status = String(form.get('status') ?? '') as Status;
		if (!['todo', 'blocked', 'built', 'done'].includes(status))
			return fail(400, {
				message: sayCode('edit.status_not_settable'),
				reauth: false
			});
		const waiting = form.get('waiting');
		const { it } = found;
		const change = statusChange(it, status, waiting === null ? undefined : String(waiting).trim());
		try {
			const result = await edits.edit(
				locals.user!,
				locals.project!,
				{ op: 'edit', id: it.id, change, ...accepting(it, status) },
				null,
				it.file,
				it.source
			);
			return respond(result, safeBack(form.get('back'), `/p/${params.repo}/board`));
		} catch (e) {
			return asMessage(e);
		}
	},

	// A person's comment for the agents (PM32), from the item page. It goes in the item's body, sets
	// `Comment:`, sends an in review, built or done item back to todo, and is posted on the item's open PRs.
	comment: async ({ locals, params, request, url }) => {
		const form = await request.formData();
		const text = String(form.get('text') ?? '')
			.replace(/\r\n/g, '\n')
			.trim();
		const back = `/p/${params.repo}/i/${encodeURIComponent(params.id)}`;
		if (!text)
			return fail(400, { comment: text, message: sayCode('comment.empty'), reauth: false });
		if (text.length > 4000)
			return fail(400, {
				comment: text,
				message: sayCode('comment.too_long', { most: 4000 }),
				reauth: false
			});
		// Who it is for afterwards (PM45): absent leaves `For:` alone, and '' is anyone's.
		const raw = form.get('for');
		const assignee = raw === null ? undefined : String(raw).trim();
		const bad = assignee ? assigneeProblem(assignee) : null;
		if (bad) return fail(400, { comment: text, message: say(bad), reauth: false });
		const { s, it } = await context(locals, params.id);
		if (it.task && s.readOnly) {
			const user = locals.user!;
			try {
				const result = await editTask(user, locals.project!, {
					id: it.id,
					path: it.task.path,
					base: null,
					change: {
						comment: {
							author: user.byEmail ? writtenName(user.name) : user.githubLogin!,
							text
						}
					},
					allowOpen: false,
					statuses: s.taskStatuses
				});
				if (result.kind === 'open-criteria' || result.kind === 'changed')
					throw new Error('A comment neither finishes a task nor has a base');
				if (result.kind !== 'conflict' && result.kind !== 'blocked' && result.kind !== 'refused')
					await edits.commentOnPrs(
						user,
						locals.project!,
						it.prs,
						{ id: it.id, url: `${url.origin}${back}` },
						quoteAgentMentions(text),
						true
					);
				return respond(result, back, { comment: text });
			} catch (e) {
				return asMessage(e, { comment: text });
			}
		}
		const op: Op = {
			op: 'comment',
			id: it.id,
			by: locals.user!.byEmail ? writtenName(locals.user!.name) : locals.user!.label,
			...(locals.user!.byEmail ? { named: true } : {}),
			date: new Date().toISOString().slice(0, 10),
			text,
			...(assignee !== undefined && assignee !== (it.assignee ?? '') ? { assignee } : {})
		};
		try {
			const result = await edits.edit(locals.user!, locals.project!, op, null, it.file, it.source);
			if (result.kind !== 'conflict' && result.kind !== 'blocked' && result.kind !== 'refused')
				await edits.commentOnPrs(
					locals.user!,
					locals.project!,
					it.prs,
					{ id: it.id, url: `${url.origin}${back}` },
					quoteAgentMentions(text)
				);
			return respond(result, back, { comment: text });
		} catch (e) {
			return asMessage(e, { comment: text });
		}
	},

	// The person has read the agents' reply (PM32): clear `Reply:`.
	read: async ({ locals, params }) => {
		const { it } = await context(locals, params.id);
		if (!it.reply) redirect(303, `/p/${params.repo}/i/${encodeURIComponent(it.id)}`);
		const op: Op = {
			op: 'edit',
			id: it.id,
			change: { meta: updateMeta(it.meta ?? [], { reply: '' }) }
		};
		try {
			const result = await edits.edit(locals.user!, locals.project!, op, null, it.file, it.source);
			return respond(result, `/p/${params.repo}/i/${encodeURIComponent(it.id)}`);
		} catch (e) {
			return asMessage(e);
		}
	},

	remove: async ({ locals, params, request }) => {
		const form = await request.formData();
		if (form.get('confirm') !== 'yes')
			return fail(400, { message: sayCode('form.tick_to_confirm'), reauth: false });
		const mode = form.get('mode');
		const { s, it } = await context(locals, params.id);
		if (it.task && s.readOnly) {
			try {
				const result = await removeTask(locals.user!, locals.project!, {
					id: it.id,
					path: it.task.path,
					base: String(form.get('base') ?? ''),
					statuses: s.taskStatuses
				});
				if (result.kind === 'refused' && result.detail === sayCode('task.changed'))
					return fail(409, { message: result.detail, changed: true, reauth: false });
				return respond(result, `/p/${params.repo}`);
			} catch (e) {
				return asMessage(e);
			}
		}
		const op: Op =
			mode === 'done'
				? {
						op: 'edit',
						id: it.id,
						change: { meta: updateMeta(it.meta ?? [], { status: 'done' }) },
						...accepting(it, 'done')
					}
				: { op: 'remove', id: it.id };
		try {
			const result = await edits.edit(locals.user!, locals.project!, op, null, it.file, it.source);
			return respond(
				result,
				mode === 'done' ? `/p/${params.repo}/i/${encodeURIComponent(it.id)}` : `/p/${params.repo}`
			);
		} catch (e) {
			return asMessage(e);
		}
	}
};
