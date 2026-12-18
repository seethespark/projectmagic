import { defineConfig } from 'vitest/config';
import adapter from '@sveltejs/adapter-vercel';
import { sveltekit } from '@sveltejs/kit/vite';

export default defineConfig({
	// When this build was made, shown beside its commit in the admin area (PM56).
	define: { __BUILT_AT__: JSON.stringify(new Date().toISOString()) },
	plugins: [
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			// Run the functions in London, next to the Neon database (eu-west-2): every page makes several
			// queries, and from Vercel's default region each crossed the Atlantic (PM13).
			adapter: adapter({ regions: ['lhr1'] }),
			// A refused page is drawn at another address than the one it is shown at (BUG5), so what it
			// loads can't be addressed from where the browser is.
			paths: { relative: false },
			// '*' turns SvelteKit's cross-site form check off: hooks.server.ts does it instead, so that Slack's
			// signed form posts get through (BUG14). Never list real origins here.
			csrf: { trustedOrigins: ['*'] }
		})
	],
	test: {
		expect: { requireAssertions: true },
		projects: [
			{
				extends: './vite.config.ts',
				test: {
					name: 'server',
					environment: 'node',
					include: ['src/**/*.{test,spec}.{js,ts}'],
					exclude: ['src/**/*.svelte.{test,spec}.{js,ts}']
				}
			}
		]
	}
});
