import { defineConfig } from '@playwright/test';

export default defineConfig({
	webServer: {
		command: 'npm run build && npm run preview',
		port: 4173,
		// Turns email on, for the pages opened from one. No test here has the app send any.
		env: { POSTMARK_SERVER_TOKEN: 'e2e' }
	},
	testMatch: '**/*.e2e.{ts,js}'
});
