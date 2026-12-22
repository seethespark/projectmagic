// Reading the item form (spec §10.1: title, meta as fields, body as markdown).
import type { ItemFormValues } from '#lib/core/edit-form.ts';
import { assigneeProblem } from '#lib/core/assignee.ts';
import { DEFAULT_TYPE, STATUSES, type Status } from '#lib/core/meta.ts';
import { say, sayCode } from '#lib/text.ts';

export type { ItemFormValues };

export function readItemForm(form: FormData): ItemFormValues {
	const get = (k: string) => String(form.get(k) ?? '').trim();
	const status = get('status') as Status;
	return {
		id: get('id'),
		title: get('title').replace(/\s+/g, ' '),
		star: form.get('star') === 'on',
		job: get('job').toUpperCase(),
		size: get('size'),
		status: (STATUSES as readonly string[]).includes(status) ? status : 'todo',
		waiting: get('waiting').replace(/\s+/g, ' '),
		// Any word is kept (spec §5.1); the form offers TYPES, default feature. Whitespace is
		// collapsed and middle dots removed, so the value can't break out of the meta line.
		type:
			get('type').replace(/\s+/g, ' ').replace(/·/g, '').trim() ||
			(form.get('bug') === '1' ? 'bug' : DEFAULT_TYPE),
		plan: get('plan'),
		branch: get('branch'),
		assignee: get('assignee').replace(/\s+/g, ''),
		epic: get('epic').replace(/\s+/g, ' '),
		body: String(form.get('body') ?? '').replace(/\r\n/g, '\n')
	};
}

/** The item's source as the form opened it. Browsers send form fields with CRLF line endings. */
export function readBase(form: FormData): string {
	return String(form.get('base') ?? '').replace(/\r\n/g, '\n');
}

export function problems(v: ItemFormValues): string | null {
	if (!v.title) return sayCode('item.title_missing');
	if (/^###|\n/.test(v.title)) return sayCode('item.title_one_line');
	if (v.job && !/^[A-Z]+$/.test(v.job)) return sayCode('item.area_form');
	if (v.type && !/^[A-Za-z0-9_-]+$/.test(v.type)) return sayCode('item.type_form');
	const bad = v.assignee ? assigneeProblem(v.assignee) : null;
	if (bad) return say(bad);
	if (v.plan && v.plan.split(',').some((n) => !/^[0-9]+(\.[0-9]+)*[a-z]?$/.test(n.trim())))
		return sayCode('item.plan_form');
	return null;
}
