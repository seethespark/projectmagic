import { generateKeyPairSync } from 'node:crypto';
import { resolve } from 'node:path';
import { defineConfig } from '@playwright/test';

// Emails the app sends in a run, written by the stand-in and read by the tests (PM100).
process.env.E2E_MAIL ??= resolve('test-results/mail.json');

export default defineConfig({
	webServer: {
		// The build is the real one. GitHub and Postmark are stood in for as it is served: see
		// test/e2e/stand-in.mjs.
		command: 'npm run build && npm run preview',
		port: 4173,
		timeout: 180_000,
		env: {
			NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ''} --import=${resolve('test/e2e/stand-in.mjs')}`,
			E2E_MAIL: process.env.E2E_MAIL,
			GITHUB_APP_SLUG: 'project-magic-e2e',
			// Any key will do: the stand-in doesn't check what is signed with it.
			GITHUB_APP_PRIVATE_KEY: generateKeyPairSync('rsa', { modulusLength: 2048 })
				.privateKey.export({ type: 'pkcs8', format: 'pem' })
				.toString(),
			POSTMARK_SERVER_TOKEN: 'e2e'
		}
	},
	testMatch: '**/*.e2e.{ts,js}'
});
