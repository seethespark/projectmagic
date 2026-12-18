import { defineConfig } from 'vitest/config';
import adapter from '@sveltejs/adapter-vercel';
import { sveltekit } from '@sveltejs/kit/vite';
import { paraglideVitePlugin } from '@inlang/paraglide-js';

export default defineConfig({
	// When this build was made, shown beside its commit in the admin area (PM56).
	define: { __BUILT_AT__: JSON.stringify(new Date().toISOString()) },
	plugins: [
		// Compiles messages/ into typed functions (PM92). The middleware is in hooks.server.ts.
		paraglideVitePlugin({
			project: './project.inlang',
			outdir: './src/lib/paraglide',
			emitReadme: false,
			// The locale comes from a cookie, then the browser's language, then en-GB.
			strategy: ['cookie', 'preferredLanguage', 'baseLocale']
		}),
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
			csrf: { trustedOrigins: ['*'] },
			// What a page may load and run (BUG15). Scripts only with SvelteKit's nonce, so script that gets
			// into a page some other way, past rehype-sanitize, doesn't run. Styles allow inline, as Svelte
			// writes style attributes; images may come from anywhere, as a repository's docs show badges.
			// Forms may lead on to GitHub and Slack, where sign-in and connecting go.
			csp: {
				mode: 'auto',
				directives: {
					'default-src': ['self'],
					// Svelte renders `onload` and `onerror="this.__e=event"` on images, to replay events from before
					// hydration: that exact text, and no other inline handler, may run.
					'script-src': [
						'self',
						'unsafe-hashes',
						'sha256-7dQwUgLau1NFCCGjfn9FsYptB6ZtWxJin6VohGIu20I='
					],
					'style-src': ['self', 'unsafe-inline', 'https://fonts.googleapis.com'],
					'font-src': ['self', 'https://fonts.gstatic.com'],
					'img-src': ['self', 'data:', 'https:'],
					'connect-src': ['self'],
					'object-src': ['none'],
					'base-uri': ['self'],
					'frame-ancestors': ['none'],
					'form-action': ['self', 'https://github.com', 'https://slack.com']
				}
			}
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
					include: ['src/**/*.{test,spec}.{js,ts}', 'eslint-rules/*.test.js'],
					exclude: ['src/**/*.svelte.{test,spec}.{js,ts}']
				}
			}
		]
	}
});
