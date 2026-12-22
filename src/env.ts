// The app's environment (spec §11.3), checked when it starts. Each is server-only, read from
// `$app/env/private`. `.env.example` says where each value comes from.
//
// Only DATABASE_URL, TOKEN_ENCRYPTION_KEY, VERCEL_ENV and CRON_SECRET stay here (PM94). The rest moved
// to the `setting` table: each is read once, for the first value of its row, and can then be removed.
import { defineEnvVars } from '@sveltejs/kit/env';

const required = (name: string) => (value: string | undefined) => {
	if (!value?.trim()) throw new Error(`${name} is not set (see .env.example)`);
	return value.trim();
};
const optional = (value: string | undefined) => value?.trim() || undefined;

export const variables = defineEnvVars({
	DATABASE_URL: { schema: required('DATABASE_URL'), description: 'Neon Postgres, pooled' },
	GITHUB_APP_ID: { schema: optional },
	GITHUB_CLIENT_ID: { schema: optional },
	GITHUB_CLIENT_SECRET: { schema: optional },
	GITHUB_APP_PRIVATE_KEY: {
		schema: optional,
		description: "The App's private key, as text (on Vercel)"
	},
	GITHUB_APP_PRIVATE_KEY_PATH: {
		schema: optional,
		description: "Or a path to the App's .pem (locally)"
	},
	GITHUB_APP_SLUG: {
		schema: optional,
		description: "The App's URL name (github.com/apps/<slug>), for the install link"
	},
	GITHUB_WEBHOOK_SECRET: { schema: optional },
	SESSION_SECRET: { schema: optional },
	TOKEN_ENCRYPTION_KEY: {
		schema: (value) => {
			const v = required('TOKEN_ENCRYPTION_KEY')(value);
			if (Buffer.from(v, 'base64').length !== 32)
				throw new Error('TOKEN_ENCRYPTION_KEY must be 32 bytes, base64 (openssl rand -base64 32)');
			return v;
		}
	},
	BOOTSTRAP_ADMIN_GITHUB_LOGIN: { schema: optional },
	SLACK_CLIENT_ID: {
		schema: optional,
		description: 'The Slack app (PM43), from its Basic Information page; unset, the app is off'
	},
	SLACK_CLIENT_SECRET: { schema: optional, description: 'The Slack app’s client secret' },
	SLACK_SIGNING_SECRET: {
		schema: optional,
		description: 'Checks that a button press came from Slack (PM43); unset, the buttons are off'
	},
	INFERENCE_PROVIDER: {
		schema: (value) => {
			const v = optional(value);
			if (v && !['ollama', 'openai', 'anthropic'].includes(v))
				throw new Error('INFERENCE_PROVIDER must be ollama, openai or anthropic');
			return v;
		},
		description: 'The model that proposes statuses (PM3); unset turns inferred statuses off'
	},
	INFERENCE_MODEL: { schema: optional },
	INFERENCE_BASE_URL: { schema: optional, description: 'Ollama: http://host:11434' },
	INFERENCE_API_KEY: { schema: optional, description: 'OpenAI, Anthropic or Ollama cloud' },
	INFERENCE_DAILY_TOKEN_LIMIT: {
		schema: (value) => {
			const n = Number(optional(value) ?? 50_000);
			if (!Number.isInteger(n) || n < 0)
				throw new Error('INFERENCE_DAILY_TOKEN_LIMIT must be a whole number of tokens');
			return n;
		},
		description: 'Tokens a project may use a day; default 50000'
	},
	BILLING_PROVIDER: {
		schema: (value) => {
			const v = optional(value);
			if (v && v !== 'stub')
				throw new Error('BILLING_PROVIDER must be stub (the only provider so far)');
			return v;
		},
		description: 'Unset turns billing off, as for a self-hosted copy'
	},
	BILLING_STUB: {
		schema: optional,
		description: 'Allows the stub provider, which takes no money, on a production deploy'
	},
	VERCEL_ENV: {
		schema: optional,
		description: 'Set by Vercel: production, preview or development'
	},
	POSTMARK_SERVER_TOKEN: {
		schema: optional,
		description: 'Sends email (PM44) through Postmark; unset turns email off'
	},
	EMAIL_FROM: {
		schema: optional,
		description: 'The sender, if not notifications@projectmagic.work; verified in Postmark'
	},
	CRON_SECRET: { schema: optional, description: 'Set by Vercel for the daily cron' }
});
