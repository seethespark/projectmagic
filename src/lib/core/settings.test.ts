import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
	DECLARED,
	fromEnvironment,
	mayMakeRows,
	missingFor,
	parseInput,
	valueOf,
	type SettingName
} from './settings.ts';

const env = (e: Record<string, string>) => (name: string) => e[name];
const none = env({});
const values =
	(v: Partial<Record<SettingName, unknown>>) =>
	(name: SettingName): unknown =>
		v[name] ?? null;

describe('the declared settings', () => {
	it('have dotted or plain lower-case names, and no name twice', () => {
		const names = DECLARED.map((d) => d.name);
		for (const n of names) expect(n).toMatch(/^[a-z_]+(\.[a-z_]+)?$/);
		expect(new Set(names).size).toBe(names.length);
	});

	it('leave the database, the settings key, the environment name and the cron in the environment', () => {
		const vars = DECLARED.flatMap((d) => ('env' in d ? [d.env] : []));
		for (const kept of ['DATABASE_URL', 'TOKEN_ENCRYPTION_KEY', 'VERCEL_ENV', 'CRON_SECRET'])
			expect(vars).not.toContain(kept);
	});
});

describe('the first value, from the environment', () => {
	it('is the variable, trimmed, or nothing', () => {
		expect(fromEnvironment('github.app_id', env({ GITHUB_APP_ID: ' 42 ' }))).toBe('42');
		expect(fromEnvironment('github.app_id', none)).toBeNull();
		expect(fromEnvironment('github.app_id', env({ GITHUB_APP_ID: '  ' }))).toBeNull();
	});

	it('is a number for a number', () => {
		const e = env({ INFERENCE_DAILY_TOKEN_LIMIT: '900' });
		expect(fromEnvironment('inference.daily_token_limit', e)).toBe(900);
	});

	it('reads a private key from the file named, when the text is unset', () => {
		const e = env({ GITHUB_APP_PRIVATE_KEY_PATH: '/k.pem' });
		expect(fromEnvironment('github.private_key', e, () => 'PEM')).toBe('PEM');
		expect(fromEnvironment('github.private_key', env({ GITHUB_APP_PRIVATE_KEY: 'a\\nb' }))).toBe(
			'a\nb'
		);
	});

	it('turns a feature on only where it is on today', () => {
		expect(fromEnvironment('slack.on', none)).toBe('off');
		expect(fromEnvironment('slack.on', env({ SLACK_CLIENT_ID: 'a' }))).toBe('off');
		expect(
			fromEnvironment('slack.on', env({ SLACK_CLIENT_ID: 'a', SLACK_CLIENT_SECRET: 'b' }))
		).toBe('on');
		expect(fromEnvironment('email.on', env({ POSTMARK_SERVER_TOKEN: 't' }))).toBe('on');
		expect(fromEnvironment('inference.on', env({ INFERENCE_PROVIDER: 'ollama' }))).toBe('off');
		expect(
			fromEnvironment('inference.on', env({ INFERENCE_PROVIDER: 'ollama', INFERENCE_API_KEY: 'k' }))
		).toBe('on');
	});

	it('leaves stub billing off on production unless it was allowed there', () => {
		const stub = { BILLING_PROVIDER: 'stub', VERCEL_ENV: 'production' };
		expect(fromEnvironment('billing.on', env(stub))).toBe('off');
		expect(fromEnvironment('billing.on', env({ ...stub, BILLING_STUB: '1' }))).toBe('on');
		expect(fromEnvironment('billing.on', env({ BILLING_PROVIDER: 'stub' }))).toBe('on');
	});
});

describe('turning a feature on', () => {
	it('names what is still missing', () => {
		expect(missingFor('slack.on', values({ 'slack.client_id': 'a' }))).toEqual([
			'slack.client_secret'
		]);
		expect(missingFor('email.on', values({ 'email.postmark_token': 't' }))).toEqual([]);
		expect(missingFor('inference.on', values({}))).toEqual(['inference.provider']);
		expect(missingFor('inference.on', values({ 'inference.provider': 'openai' }))).toEqual([
			'inference.api_key'
		]);
		expect(
			missingFor(
				'inference.on',
				values({ 'inference.provider': 'ollama', 'inference.base_url': 'http://x' })
			)
		).toEqual([]);
	});
});

describe('what a person types', () => {
	it('is checked against the kind', () => {
		expect(parseInput('inference.daily_token_limit', '12')).toEqual({ ok: true, value: 12 });
		expect(parseInput('inference.daily_token_limit', '-1')).toEqual({ ok: false });
		expect(parseInput('inference.provider', 'openai')).toEqual({ ok: true, value: 'openai' });
		expect(parseInput('inference.provider', 'other')).toEqual({ ok: false });
		expect(parseInput('inference.base_url', 'ftp://x')).toEqual({ ok: false });
		expect(parseInput('github.private_key', 'a\\nb ')).toEqual({ ok: true, value: 'a\nb' });
		expect(parseInput('slack.client_id', '  ')).toEqual({ ok: false });
	});

	it('gives the default where there is no value', () => {
		expect(valueOf('inference.daily_token_limit', null)).toBe(50_000);
		expect(valueOf('slack.on', null)).toBe('off');
		expect(valueOf('slack.client_id', null)).toBeNull();
	});
});

it('has a name and help in the catalogue for every setting on the list', () => {
	const catalogue = JSON.parse(readFileSync('messages/en-GB.json', 'utf8')) as Record<
		string,
		string
	>;
	for (const d of DECLARED.filter((d) => !('elsewhere' in d))) {
		const id = `setting_${d.name.replace('.', '_')}`;
		expect(catalogue[id], id).toBeTruthy();
		expect(catalogue[`${id}_help`], `${id}_help`).toBeTruthy();
	}
});

it('makes rows on production, or away from Vercel, and never on a preview', () => {
	expect(mayMakeRows('production')).toBe(true);
	expect(mayMakeRows(undefined)).toBe(true);
	expect(mayMakeRows('preview')).toBe(false);
	expect(mayMakeRows('development')).toBe(false);
});
