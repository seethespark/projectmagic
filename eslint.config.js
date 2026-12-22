import prettier from 'eslint-config-prettier';
import path from 'node:path';
import js from '@eslint/js';
import svelte from 'eslint-plugin-svelte';
import { defineConfig, includeIgnoreFile } from 'eslint/config';
import globals from 'globals';
import ts from 'typescript-eslint';
import projectmagic from './eslint-rules/no-raw-text.js';

const gitignorePath = path.resolve(import.meta.dirname, '.gitignore');

export default defineConfig(
	includeIgnoreFile(gitignorePath),
	{ ignores: ['spikes/', 'design/stitch/', 'test/fixtures/'] },
	js.configs.recommended,
	ts.configs.recommended,
	svelte.configs.recommended,
	prettier,
	svelte.configs.prettier,
	{
		languageOptions: { globals: { ...globals.browser, ...globals.node } },
		rules: {
			// typescript-eslint strongly recommend that you do not use the no-undef lint rule on TypeScript projects.
			// see: https://typescript-eslint.io/troubleshooting/faqs/eslint/#i-get-errors-from-the-no-undef-rule-about-global-variables-not-being-defined-even-though-there-are-no-typescript-errors
			'no-undef': 'off',
			// Every {@html} is markdown rendered on the server through rehype-sanitize (render.ts,
			// spec §11.3), never raw text from a branch.
			'svelte/no-at-html-tags': 'off',
			// The app has no base path, so its absolute hrefs need no resolve().
			'svelte/no-navigation-without-resolve': 'off'
		}
	},
	{
		files: ['**/*.svelte', '**/*.svelte.ts', '**/*.svelte.js'],
		languageOptions: {
			parserOptions: {
				projectService: true,
				extraFileExtensions: ['.svelte'],
				parser: ts.parser
			}
		}
	},
	{
		// The core is pure: no I/O and nothing from the server shell (spec §12).
		files: ['src/lib/core/**/*.ts'],
		ignores: ['src/lib/core/**/*.test.ts', 'src/lib/core/fixtures.ts'],
		rules: {
			'no-restricted-imports': [
				'error',
				{
					patterns: [
						{ group: ['node:*', 'fs', 'path', 'http', 'https'], message: 'The core does no I/O.' },
						{
							group: ['#lib/server/*', '$lib/server/*', '../server/*'],
							message: 'The core is pure.'
						}
					]
				}
			]
		}
	},
	{
		// Components hold no user-facing words: they come from messages/ (standards.md §3; PM92). On for the
		// components moved so far; PM93 moves the rest and turns it on for all of src/.
		files: [
			'src/routes/tenant/members/+page.svelte',
			'src/routes/admin/audit/changes/+page.svelte',
			'src/routes/admin/support/+page.svelte',
			'src/routes/admin/agents/+page.svelte',
			'src/routes/help/**/*.svelte',
			'src/lib/components/ServiceSettings.svelte',
			'src/lib/components/Landing.svelte',
			'src/lib/components/Overview.svelte',
			'src/routes/admin/ops/**/*.svelte',
			'src/routes/admin/tiers/+page.svelte',
			'src/routes/admin/tenants/\\[id\\]/+page.svelte',
			'src/routes/admin/+layout.svelte',
			'src/routes/admin/+page.svelte',
			'src/routes/admin/audit/+page.svelte',
			'src/routes/admin/feedback/+page.svelte',
			'src/routes/admin/installations/+page.svelte',
			'src/routes/admin/settings/+page.svelte',
			'src/routes/admin/tenants/+page.svelte',
			'src/routes/admin/users/+page.svelte',
			'src/routes/about/+page.svelte',
			'src/routes/activity/+page.svelte',
			'src/routes/ask/+page.svelte',
			'src/routes/search/+page.svelte',
			'src/routes/demo/**/*.svelte',
			'src/lib/components/project/*.svelte',
			'src/lib/components/AssigneeFilter.svelte',
			'src/lib/components/AttentionList.svelte',
			'src/lib/components/EpicFilter.svelte',
			'src/lib/components/Evidence.svelte',
			'src/lib/components/FeedbackButton.svelte',
			'src/lib/components/FilterBar.svelte',
			'src/lib/components/ItemForm.svelte',
			'src/lib/components/ItemRow.svelte',
			'src/lib/components/ProjectTabs.svelte',
			'src/lib/components/PublicPage.svelte',
			'src/lib/components/WeekBars.svelte',
			'src/routes/+error.svelte',
			'src/routes/+layout.svelte',
			'src/lib/components/Words.svelte',
			'src/lib/components/EmailPrompt.svelte',
			'src/routes/billing/stub/\\[checkout\\]/+page.svelte',
			'src/routes/email/confirm/\\[token\\]/+page.svelte',
			'src/routes/email/unsubscribe/\\[token\\]/+page.svelte',
			'src/routes/invite/\\[token\\]/+page.svelte',
			'src/routes/settings/+page.svelte',
			'src/routes/signin/+page.svelte',
			'src/routes/signin/email/\\[token\\]/+page.svelte',
			'src/routes/slack/installed/+page.svelte',
			'src/routes/slack/linked/+page.svelte',
			'src/routes/tenant/+layout.svelte',
			'src/routes/tenant/+page.svelte',
			'src/routes/tenant/access/+page.svelte',
			'src/routes/tenant/audit/+page.svelte',
			'src/routes/tenant/billing/+page.svelte',
			'src/routes/tenant/delete/+page.svelte',
			'src/routes/tenant/installations/+page.svelte',
			'src/routes/tenant/settings/+page.svelte',
			'src/routes/welcome/+page.svelte',
			'src/routes/p/**/*.svelte'
		],
		plugins: { projectmagic },
		rules: { 'projectmagic/no-raw-text': 'error' }
	}
);
