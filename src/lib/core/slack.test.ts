import { describe, expect, it } from 'vitest';
import { buttonValue, readButton, sendBackView, slackDigest } from './slack.ts';
import type { DigestProject } from './evidence.ts';

const item = (id: string, title = 'T', waiting: string | null = 'Sam’s check') => ({
	id,
	title,
	kind: 'built' as const,
	waiting,
	days: 2,
	url: `https://pm.test/p/web/i/${id}`
});
const project = (items: DigestProject['items']): DigestProject => ({
	name: 'web',
	url: 'https://pm.test/p/web',
	items
});
const S = 'https://pm.test/settings#slack';
const text = (m: ReturnType<typeof slackDigest>) =>
	JSON.stringify(m!.blocks.map((b) => (b as { text?: { text: string } }).text?.text ?? ''));

describe('the daily Slack message (PM43)', () => {
	it('isn’t sent when nothing waits and nothing needs them', () => {
		expect(slackDigest([project([])], [], S)).toBeNull();
	});

	it('lists what waits, with what needs them first', () => {
		const m = slackDigest(
			[project([item('WE1')])],
			[{ title: 'Sign in again', text: 'Two edits wait.', url: 'https://pm.test/signin' }],
			S
		)!;
		expect(m.text).toBe('1 thing needs you, and 1 item is waiting on a person in Project Magic');
		const t = text(m);
		expect(t.indexOf('Sign in again')).toBeLessThan(t.indexOf('WE1'));
		expect(t).toContain('<https://pm.test/p/web/i/WE1|WE1> T (to check, 2d) — Sam’s check');
	});

	it('mentions nobody and links nowhere else, whatever a title says', () => {
		const t = text(
			slackDigest([project([item('WE1', '<!channel> <@U1> <https://evil.test|x> & co')])], [], S)
		);
		expect(t).not.toMatch(/<!channel>|<@U1>|<https:\/\/evil/);
		expect(t).toContain('&lt;!channel&gt; &lt;@U1&gt; &lt;https://evil.test|x&gt; &amp; co');
	});

	it('keeps a link’s label from ending it early', () => {
		const p = { ...project([item('WE1')]), name: 'a|b>c' };
		expect(text(slackDigest([p], [], S))).toContain('|a¦b&gt;c>');
	});

	it('stays inside Slack’s limits', () => {
		const many = Array.from({ length: 30 }, (_, i) => item(`WE${i}`, 'x'.repeat(200)));
		const m = slackDigest(
			Array.from({ length: 60 }, () => project(many)),
			[],
			S
		)!;
		expect(m.blocks.length).toBeLessThanOrEqual(50);
		for (const b of m.blocks) {
			const s = (b as { text?: { text: string } }).text?.text ?? '';
			expect(s.length).toBeLessThan(3000);
		}
		expect(text(m)).toContain('and ');
	});
});

describe('Accept and Send back (PM43)', () => {
	const built = (id: string) => ({ ...item(id), kind: 'built' as const });
	const actionsOf = (m: ReturnType<typeof slackDigest>) =>
		m!.blocks.filter((b) => b.type === 'actions') as {
			elements: { action_id: string; value: string }[];
		}[];

	it('offers them only on built items in projects they may accept in, and only when asked', () => {
		const p = {
			...project([built('WE1'), { ...item('WE2'), kind: 'blocked' as const }]),
			accept: 'prj_01JF8Y4Z2AFCZ9Y0014D2PF2DB'
		};
		const other = { ...project([built('OT1')]), name: 'other' };
		const m = slackDigest([p, other], [], S, true);
		expect(actionsOf(m).map((a) => a.elements.map((e) => `${e.action_id} ${e.value}`))).toEqual([
			[`accept prj_01JF8Y4Z2AFCZ9Y0014D2PF2DB:WE1`, `send_back prj_01JF8Y4Z2AFCZ9Y0014D2PF2DB:WE1`]
		]);
		expect(actionsOf(slackDigest([p], [], S, false))).toEqual([]);
		expect(text(m)).toContain('WE2');
	});

	it('gives at most ten items buttons, and lists the rest', () => {
		const p = {
			...project(Array.from({ length: 14 }, (_, i) => built(`WE${i}`))),
			accept: 'prj_01JF8Y4Z2AFCZ9Y0014D2PF2DB'
		};
		const m = slackDigest([p], [], S, true)!;
		expect(actionsOf(m)).toHaveLength(10);
		expect(text(m)).toContain('WE13');
		expect(m.blocks.length).toBeLessThanOrEqual(50);
	});

	it('leaves room for every project, and keeps a long title inside a section', () => {
		const many = Array.from({ length: 20 }, (_, n) => ({
			...project([built(`P${n}`)]),
			name: `p${n}`,
			accept: 'prj_01JF8Y4Z2AFCZ9Y0014D2PF2DB'
		}));
		const m = slackDigest(many, [], S, true)!;
		expect(m.blocks.length).toBeLessThanOrEqual(50);
		expect(text(m)).toContain('P19');
		const long = slackDigest(
			[
				{
					...project([built('WE1')]),
					accept: 'prj_01JF8Y4Z2AFCZ9Y0014D2PF2DB',
					items: [{ ...built('WE1'), title: 'x'.repeat(5000) }]
				}
			],
			[],
			S,
			true
		)!;
		for (const b of long.blocks)
			expect(((b as { text?: { text: string } }).text?.text ?? '').length).toBeLessThan(3000);
	});

	it('asks for no more than Slack’s form takes', () => {
		const input = sendBackView('WE1', '{}').blocks.find((b) => b.type === 'input') as {
			element: { max_length: number };
		};
		expect(input.element.max_length).toBeLessThanOrEqual(3000);
	});

	it('reads only a well-formed button', () => {
		// A button carries the project's formatted id (PM91), which the action parses again.
		expect(readButton(buttonValue('prj_01JF8Y4Z2AFCZ9Y0014D2PF2DB', 'WE1'))).toEqual({
			project: 'prj_01JF8Y4Z2AFCZ9Y0014D2PF2DB',
			item: 'WE1'
		});
		expect(readButton('prj_01JF8Y4Z2AFCZ9Y0014D2PF2DB:WE1 x')).toBeNull();
		expect(readButton('7:WE1')).toBeNull();
		expect(readButton('x:WE1')).toBeNull();
	});
});
