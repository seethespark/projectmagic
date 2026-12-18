import { describe, expect, it } from 'vitest';
import { slackDigest } from './slack.ts';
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
