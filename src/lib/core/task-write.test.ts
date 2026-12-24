import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { parseTaskFile } from './task-folder.ts';
import { writeTask, type TaskChange, type TaskWrite } from './task-write.ts';

const statuses = ['To Do', 'In Progress', 'Done'];
const now = new Date('2026-12-24T21:00:00.000Z');
const source = `---
id: TASK-7
title: Fix search
status: To Do
assignee:
  - @claude
created_date: '2026-12-01 09:00'
labels: []
dependencies: []
onStatusChange: 'echo hi'
custom: keep   # me
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Search is slow.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Fast
<!-- AC:END -->
`;

const write = (change: TaskChange, text = source, allowOpen = false) =>
	writeTask(text, change, { statuses, now, allowOpen });
const done = (r: TaskWrite) => {
	if (!r.ok) throw new Error(r.reason);
	return r.text;
};
const yamlOf = (text: string) =>
	parse(text.split(/^---\r?$/m)[1].replace('- @claude', "- '@claude'"), { schema: 'failsafe' });
const read = (text: string) => {
	const r = parseTaskFile(text, { folder: 'tasks', statuses });
	if (!r.ok) throw new Error(r.reason);
	return r.task;
};

describe('writeTask', () => {
	it('changes only the lines of what changed', () => {
		const out = done(write({ title: 'Search is quick' }));
		expect(out).toBe(
			source
				.replace('title: Fix search', 'title: Search is quick')
				.replace('dependencies: []\n', 'dependencies: []\n')
				.replace(
					'custom: keep   # me\n',
					"custom: keep   # me\nupdated_date: '2026-12-24T21:00:00Z'\nfield_updated_at:\n  content: '2026-12-24T21:00:00.000Z'\n"
				)
		);
	});

	it('writes nothing when nothing differs', () => {
		const t = read(source);
		expect(done(write({ title: t.title, status: 'To Do', body: t.body, labels: [] }))).toBe(source);
	});

	it('records a status change in the history, starting it if there is none', () => {
		const first = done(write({ status: 'In Progress' }));
		expect(yamlOf(first).workflow_history).toEqual([
			{ at: '2026-12-24T21:00:00Z', from: 'To Do', status: 'In Progress' }
		]);
		const second = done(write({ status: 'To Do' }, first));
		expect(yamlOf(second).workflow_history).toHaveLength(2);
		// The stamp is later than the one it replaces, whatever the clock says.
		expect(yamlOf(second).field_updated_at.status).toBe('2026-12-24T21:00:00.001Z');
		expect(yamlOf(second).onStatusChange).toBe('echo hi');
	});

	it('refuses a status that is not the team’s', () => {
		expect(write({ status: 'Built' })).toEqual({ ok: false, reason: 'value' });
	});

	it('asks before finishing with unchecked criteria', () => {
		expect(write({ status: 'Done' })).toEqual({ ok: false, reason: 'open-criteria' });
		expect(read(done(write({ status: 'Done' }, source, true))).done).toBe(true);
	});

	it.each([
		'a\nonStatusChange: rm -rf /',
		'a\ronStatusChange: x',
		'a\u2028onStatusChange: x',
		'a\u0085b'
	])('refuses a value with a line break or control character (%j)', (bad) => {
		for (const change of [
			{ title: bad },
			{ labels: [bad] },
			{ assignees: [bad] },
			{ priority: bad }
		])
			expect(write(change)).toEqual({ ok: false, reason: 'value' });
	});

	it.each([
		`"; onStatusChange: x`,
		`' onStatusChange: 'x`,
		'a: b # c',
		'---',
		'null',
		'true',
		'[x]',
		'{a: 1}',
		'*alias',
		'&anchor',
		'<<: *x',
		'- item',
		'|'
	])('keeps %j as a value and changes no other key', (odd) => {
		const out = done(write({ title: odd, labels: [odd], assignees: [odd], priority: odd }));
		const after = yamlOf(out);
		expect(after).toMatchObject({
			title: odd,
			labels: [odd],
			assignee: [odd],
			priority: odd,
			onStatusChange: 'echo hi',
			custom: 'keep'
		});
		expect(Object.keys(after).sort()).toEqual(
			[...Object.keys(yamlOf(source)), 'priority', 'updated_date', 'field_updated_at'].sort()
		);
	});

	it('takes a priority away', () => {
		const out = done(write({ priority: null }, done(write({ priority: 'high' }))));
		expect(out).not.toContain('priority');
	});

	it('keeps CRLF endings and a byte order mark', () => {
		const crlf = '\uFEFF' + source.replaceAll('\n', '\r\n');
		const out = done(write({ title: 'New', body: 'One\nTwo\n' + read(source).body }, crlf));
		expect(out.startsWith('\uFEFF---\r\n')).toBe(true);
		expect(out.replaceAll('\r\n', '')).not.toContain('\n');
	});

	it('refuses a repeated key', () => {
		const twice = source.replace('status: To Do\n', 'status: To Do\nstatus: Done\n');
		expect(write({ title: 'x' }, twice)).toEqual({ ok: false, reason: 'repeated-key' });
	});

	it('refuses a key it cannot rewrite safely', () => {
		const anchored = source.replace('title: Fix search', 'title: &t Fix search') + '';
		const used = anchored.replace('custom: keep   # me', 'custom: *t');
		expect(write({ title: 'x' }, used).ok).toBe(false);
	});

	it('refuses text that drops, adds or reorders section markers', () => {
		const body = read(source).body;
		for (const bad of [
			body.replace('<!-- AC:END -->', ''),
			`${body}\n<!-- AC:END -->`,
			`${body}\n<!-- COMMENTS:BEGIN -->`
		])
			expect(write({ body: bad })).toEqual({ ok: false, reason: 'markers' });
		expect(read(done(write({ body: body.replace('slow', 'quick') }))).body).toContain('quick');
	});

	it('adds comments where Backlog.md keeps them', () => {
		const one = done(write({ comment: { author: 'nick', text: 'First' } }));
		expect(one).toContain(
			'## Comments\n\n<!-- COMMENTS:BEGIN -->\nauthor: nick\ncreated: 2026-12-24T21:00:00Z\n\n---\n\nFirst\n\n---\n<!-- COMMENTS:END -->'
		);
		// After the acceptance criteria, there being no notes or plan.
		expect(one.indexOf('## Comments')).toBeGreaterThan(one.indexOf('<!-- AC:END -->'));
		const two = done(write({ comment: { author: 'sam', text: 'Second' } }, one));
		expect(two.match(/## Comments/g)).toHaveLength(1);
		expect(two.indexOf('Second')).toBeGreaterThan(two.indexOf('First'));
		const notes = source + '\n## Implementation Notes\n\nn\n\n## Final Summary\n\nf\n';
		const placed = done(write({ comment: { author: 'a', text: 'c' } }, notes));
		expect(placed.indexOf('## Comments')).toBeGreaterThan(
			placed.indexOf('## Implementation Notes')
		);
		expect(placed.indexOf('## Comments')).toBeLessThan(placed.indexOf('## Final Summary'));
	});

	it('refuses a comment that could break out of its block', () => {
		for (const text of ['a\n---\nb', '<!-- COMMENTS:END -->', '  <!--comment:begin-->', '  '])
			expect(write({ comment: { author: 'a', text } })).toEqual({ ok: false, reason: 'comment' });
	});
});

describe('writeTask, from the review of #236', () => {
	const ticked = source.replace('- [ ] #1 Fast', '- [x] #1 Fast');

	it('looks for open criteria in the text being saved', () => {
		const body = read(ticked).body;
		expect(write({ status: 'Done', body }).ok).toBe(true);
		expect(write({ status: 'Done', body: read(source).body }, ticked)).toEqual({
			ok: false,
			reason: 'open-criteria'
		});
	});

	it('refuses, rather than throws, on a quoted history key or an impossible date', () => {
		const quoted = source.replace(
			'custom: keep   # me',
			'"workflow_history":\n  - at: x\n    status: To Do'
		);
		expect(write({ status: 'In Progress' }, quoted).ok).toBe(false);
		const late = source.replace(
			'custom: keep   # me',
			"field_updated_at:\n  content: '+275760-09-13T00:00:00.000Z'"
		);
		expect(write({ title: 'x' }, late)).toEqual({ ok: false, reason: 'value' });
	});

	it('refuses a file with mixed line endings', () => {
		const mixed = source.replace('Search is slow.\n', 'Search is slow.\r\n');
		expect(write({ title: 'x' }, mixed)).toEqual({ ok: false, reason: 'line-endings' });
	});

	it('refuses a comment where older comment blocks would hide it', () => {
		const old = `${source}\n## Comments\n\n<!-- COMMENTS:BEGIN -->\n<!-- COMMENT:BEGIN -->\nauthor: a\n\nhello\n<!-- COMMENT:END -->\n<!-- COMMENTS:END -->\n`;
		expect(write({ comment: { author: 'a', text: 'c' } }, old)).toEqual({
			ok: false,
			reason: 'old-comments'
		});
	});

	it('does not put a comment inside a code block', () => {
		const fenced = `${source}\n## Implementation Notes\n\n\`\`\`md\n## Not a heading\n\`\`\`\n\n## Final Summary\n\nf\n`;
		const out = done(write({ comment: { author: 'a', text: 'c' } }, fenced));
		expect(out).toContain('```md\n## Not a heading\n```\n\n## Comments');
	});

	it('treats an empty history or stamp key as none', () => {
		const empty = source.replace('custom: keep   # me', 'workflow_history:\nfield_updated_at:');
		const out = done(write({ status: 'In Progress' }, empty));
		expect(yamlOf(out).workflow_history).toHaveLength(1);
		expect(yamlOf(out).field_updated_at.status).toBe(now.toISOString());
	});

	it('lets an ordinary HTML comment into the text', () => {
		const body = `${read(source).body}\n<!-- TODO -->`;
		expect(write({ body }).ok).toBe(true);
	});
});

describe('writeTask and a code fence left open', () => {
	const comment = (text: string, from: string) =>
		done(write({ comment: { author: 'a', text } }, from));

	it.each(['see:\n```\nlog', 'see:\n~~~\nlog'])('keeps one comments section after %j', (open) => {
		const two = comment('second', comment(open, source));
		expect(two.match(/^## Comments$/gm)).toHaveLength(1);
		expect(two.indexOf('second')).toBeGreaterThan(two.indexOf('log'));
		// A fence in a later comment must not close the open one across the end marker.
		const three = comment('third', comment('```\nx\n```', two));
		expect(three.match(/^## Comments$/gm)).toHaveLength(1);
	});

	it('ends an open fence at a section marker', () => {
		const notes = `${source}\n## Implementation Notes\n\n<!-- SECTION:NOTES:BEGIN -->\n\`\`\`\nlog\n<!-- SECTION:NOTES:END -->\n\n## Final Summary\n\nf\n`;
		const out = comment('c', notes);
		expect(out.indexOf('## Comments')).toBeGreaterThan(out.indexOf('SECTION:NOTES:END'));
		expect(out.indexOf('## Comments')).toBeLessThan(out.indexOf('## Final Summary'));
	});
});
