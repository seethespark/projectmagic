// The Slack app's manifest (PM84) asks for what the code uses, and keeps to Slack's limits
// (https://docs.slack.dev/reference/app-manifest), so the app made from it works as it is.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { SHORTCUTS, SLACK_BOT_SCOPES, SLACK_USER_SCOPES } from '#lib/core/slack.ts';
import { ROUTES } from './routes.ts';

interface Manifest {
	display_information: { name: string; description: string; long_description: string };
	features: {
		app_home: { messages_tab_enabled: boolean };
		shortcuts: { name: string; type: string; callback_id: string; description: string }[];
	};
	oauth_config: { redirect_urls: string[]; scopes: { bot: string[]; user: string[] } };
	settings: { interactivity: { is_enabled: boolean; request_url: string } };
}
const m: Manifest = parse(readFileSync('docs/slack-app.yaml', 'utf8'));

describe('docs/slack-app.yaml', () => {
	it('asks for exactly the scopes the sign-in links ask for', () => {
		expect([...m.oauth_config.scopes.bot].sort()).toEqual([...SLACK_BOT_SCOPES].sort());
		expect(m.oauth_config.scopes.user).toEqual([...SLACK_USER_SCOPES]);
	});
	it('may add shortcuts to a workspace (BUG24)', () => {
		expect(SLACK_BOT_SCOPES).toContain('commands');
	});
	it('has the shortcuts the endpoint answers', () => {
		expect(m.features.shortcuts.map((s) => [s.type, s.callback_id])).toEqual([
			['global', SHORTCUTS.raise],
			['message', SHORTCUTS.raiseMessage]
		]);
	});
	it('sends people and presses only to routes that exist', () => {
		const urls = [...m.oauth_config.redirect_urls, m.settings.interactivity.request_url];
		for (const u of urls) {
			expect(new URL(u).protocol).toBe('https:');
			expect(ROUTES).toHaveProperty([new URL(u).pathname]);
		}
		expect(m.settings.interactivity.is_enabled).toBe(true);
		expect(m.features.app_home.messages_tab_enabled).toBe(true);
	});
	it('sends presses to the address that answers them, not the one that redirects', () => {
		expect(m.settings.interactivity.request_url).toBe(
			'https://www.projectmagic.work/api/slack/interact'
		);
	});
	it('keeps to Slack’s lengths', () => {
		const d = m.display_information;
		expect(d.name.length).toBeLessThanOrEqual(35);
		expect(d.description.length).toBeLessThanOrEqual(140);
		expect(d.long_description.length).toBeGreaterThanOrEqual(175);
		expect(d.long_description.length).toBeLessThanOrEqual(4000);
		for (const s of m.features.shortcuts) {
			expect(s.name.length).toBeLessThanOrEqual(24);
			// Among every app's shortcuts, it has to say whose it is (BUG26).
			expect(s.name).toContain('Project Magic');
			expect(s.description.length).toBeLessThanOrEqual(150);
		}
	});
});
