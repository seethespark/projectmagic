// The service's settings (spec §11.3, PM94; docs/data-design-2.md §1): what each is, what its first value
// is when it moves out of the environment, and what a feature needs before it can be on. Pure.
import { stubAvailable } from './plans.ts';

export type Kind = 'text' | 'secret' | 'number' | 'choice' | 'address' | 'object';

export interface Declared {
	name: string;
	kind: Kind;
	/** The variable it moved from, for its first value. */
	env?: string;
	choices?: readonly string[];
	default?: string | number;
	/** Replaced, never cleared: without it nobody can sign in, or a signature would be checked with
	 * nothing. */
	required?: true;
	/** Set by a page of its own, not the list of service settings. */
	elsewhere?: true;
}

const ON_OFF = ['on', 'off'] as const;
const onOff = (name: string) =>
	({ name, kind: 'choice', choices: ON_OFF, default: 'off' }) as const;

export const DECLARED = [
	{ name: 'github.app_id', kind: 'text', env: 'GITHUB_APP_ID', required: true },
	{ name: 'github.app_slug', kind: 'text', env: 'GITHUB_APP_SLUG' },
	{ name: 'github.client_id', kind: 'text', env: 'GITHUB_CLIENT_ID', required: true },
	{ name: 'github.client_secret', kind: 'secret', env: 'GITHUB_CLIENT_SECRET', required: true },
	{ name: 'github.private_key', kind: 'secret', env: 'GITHUB_APP_PRIVATE_KEY', required: true },
	{ name: 'github.webhook_secret', kind: 'secret', env: 'GITHUB_WEBHOOK_SECRET', required: true },
	{ name: 'session.secret', kind: 'secret', env: 'SESSION_SECRET', required: true },
	{ name: 'admin.bootstrap_login', kind: 'text', env: 'BOOTSTRAP_ADMIN_GITHUB_LOGIN' },
	onOff('slack.on'),
	{ name: 'slack.client_id', kind: 'text', env: 'SLACK_CLIENT_ID' },
	{ name: 'slack.client_secret', kind: 'secret', env: 'SLACK_CLIENT_SECRET' },
	{ name: 'slack.signing_secret', kind: 'secret', env: 'SLACK_SIGNING_SECRET' },
	onOff('email.on'),
	{ name: 'email.postmark_token', kind: 'secret', env: 'POSTMARK_SERVER_TOKEN' },
	{ name: 'email.from', kind: 'text', env: 'EMAIL_FROM' },
	onOff('inference.on'),
	{
		name: 'inference.provider',
		kind: 'choice',
		env: 'INFERENCE_PROVIDER',
		choices: ['ollama', 'openai', 'anthropic']
	},
	{ name: 'inference.model', kind: 'text', env: 'INFERENCE_MODEL' },
	{ name: 'inference.base_url', kind: 'address', env: 'INFERENCE_BASE_URL' },
	{ name: 'inference.api_key', kind: 'secret', env: 'INFERENCE_API_KEY' },
	{
		name: 'inference.daily_token_limit',
		kind: 'number',
		env: 'INFERENCE_DAILY_TOKEN_LIMIT',
		default: 50_000
	},
	onOff('billing.on'),
	{ name: 'billing.provider', kind: 'choice', env: 'BILLING_PROVIDER', choices: ['stub'] },
	// These three moved from `platform_setting`, and have their own forms.
	{ name: 'signup', kind: 'choice', choices: ['open', 'approval', 'closed'], elsewhere: true },
	{ name: 'alerts', kind: 'object', elsewhere: true },
	{ name: 'default_tier', kind: 'text', elsewhere: true }
] as const satisfies readonly Declared[];

export type SettingName = (typeof DECLARED)[number]['name'];

const byName = new Map<string, Declared>(DECLARED.map((d) => [d.name, d]));
export const declared = (name: string): Declared | undefined => byName.get(name);
export const isSettingName = (v: unknown): v is SettingName =>
	typeof v === 'string' && byName.has(v);

/** A variable's value, by name; a missing or blank one is unset. */
export type Environment = (name: string) => string | undefined;

const unescape = (key: string) => key.replace(/\\n/g, '\n');

/** The first value of a setting's row: what the app does today with these variables. `readFile` reads
 * the private key named by GITHUB_APP_PRIVATE_KEY_PATH. */
export function fromEnvironment(
	name: SettingName,
	env: Environment,
	readFile?: (path: string) => string
): string | number | null {
	const get = (variable: string) => env(variable)?.trim() || undefined;
	const on = (yes: boolean) => (yes ? 'on' : 'off');
	switch (name) {
		case 'slack.on':
			return on(!!(get('SLACK_CLIENT_ID') && get('SLACK_CLIENT_SECRET')));
		case 'email.on':
			return on(!!get('POSTMARK_SERVER_TOKEN'));
		case 'inference.on': {
			const provider = get('INFERENCE_PROVIDER');
			const key = get('INFERENCE_API_KEY');
			return on(provider === 'ollama' ? !!(get('INFERENCE_BASE_URL') || key) : !!(provider && key));
		}
		case 'billing.on':
			return on(
				stubAvailable({
					provider: get('BILLING_PROVIDER'),
					stub: get('BILLING_STUB'),
					vercelEnv: get('VERCEL_ENV')
				})
			);
		case 'github.private_key': {
			const text = get('GITHUB_APP_PRIVATE_KEY');
			if (text) return unescape(text);
			const path = get('GITHUB_APP_PRIVATE_KEY_PATH');
			return path && readFile ? readFile(path) : null;
		}
		default: {
			const d = byName.get(name)!;
			const v = d.env ? get(d.env) : undefined;
			if (v === undefined) return null;
			if (d.kind !== 'number') return v;
			const n = Number(v);
			return Number.isInteger(n) && n >= 0 ? n : null;
		}
	}
}

/** A stored value, or the default where there is none. */
export const valueOf = (name: SettingName, stored: unknown): unknown =>
	stored ?? byName.get(name)!.default ?? null;

/** What a person typed, as the setting's kind; blank is not a value (clearing is its own action). */
export function parseInput(
	name: SettingName,
	raw: string
): { ok: true; value: string | number } | { ok: false } {
	const d = byName.get(name)!;
	const text = raw.trim();
	if (!text || d.kind === 'object') return { ok: false };
	if (d.kind === 'number') {
		const n = Number(text);
		return Number.isInteger(n) && n >= 0 ? { ok: true, value: n } : { ok: false };
	}
	if (d.kind === 'choice' && !d.choices!.includes(text)) return { ok: false };
	if (d.kind === 'address' && !/^https?:\/\/[^\s]+$/.test(text)) return { ok: false };
	return { ok: true, value: name === 'github.private_key' ? unescape(text) : text };
}

export type Feature = 'slack.on' | 'email.on' | 'inference.on' | 'billing.on';
export const isFeature = (name: string): name is Feature =>
	['slack.on', 'email.on', 'inference.on', 'billing.on'].includes(name);

/** The settings a feature still needs before it can be turned on. */
export function missingFor(feature: Feature, value: (name: SettingName) => unknown): SettingName[] {
	const unset = (...names: SettingName[]) => names.filter((n) => !value(n));
	switch (feature) {
		case 'slack.on':
			return unset('slack.client_id', 'slack.client_secret');
		case 'email.on':
			return unset('email.postmark_token');
		case 'billing.on':
			return unset('billing.provider');
		case 'inference.on': {
			const provider = value('inference.provider');
			if (!provider) return ['inference.provider'];
			// Ollama needs somewhere to call: its own address, or a key for Ollama's cloud.
			if (provider === 'ollama' && value('inference.base_url')) return [];
			return unset('inference.api_key');
		}
	}
}

/** Only production (or a copy away from Vercel) makes rows: a preview that can reach production's
 * database would leave it the preview's values, or none, for good. */
export const mayMakeRows = (vercelEnv: string | undefined): boolean =>
	!vercelEnv || vercelEnv === 'production';
