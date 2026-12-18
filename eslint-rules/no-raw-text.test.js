import { ESLint } from 'eslint';
import svelteParser from 'svelte-eslint-parser';
import { describe, expect, it } from 'vitest';
import projectmagic from './no-raw-text.js';

// Only the rule under test, with the Svelte parser: the repo's own config is type-aware and needs real files.
const eslint = new ESLint({
	overrideConfigFile: true,
	overrideConfig: [
		{
			files: ['**/*.svelte'],
			languageOptions: { parser: svelteParser },
			plugins: { projectmagic },
			rules: { 'projectmagic/no-raw-text': 'error' }
		}
	]
});

/** The messages the rule reports for a Svelte component with this markup. */
async function lint(markup) {
	const [result] = await eslint.lintText(
		`<script lang="ts">\n\tlet value = $state('');\n</script>\n\n${markup}\n`,
		{
			filePath: 'src/routes/example/+page.svelte'
		}
	);
	return result.messages
		.filter((m) => m.ruleId === 'projectmagic/no-raw-text')
		.map((m) => m.message);
}

describe('projectmagic/no-raw-text', () => {
	it('rejects words in markup', async () => {
		const reported = await lint('<h1>Sign in</h1>');
		expect(reported).toHaveLength(1);
		expect(reported[0]).toContain('Sign in');
	});

	it('rejects words after an expression, and in nested elements', async () => {
		expect(await lint('<p>{value} items</p>')).toHaveLength(1);
		expect(await lint('<div><span>Hello</span></div>')).toHaveLength(1);
	});

	it('rejects literals in the attributes people read', async () => {
		expect(await lint('<img src="/x.svg" alt="A logo" />')).toHaveLength(1);
		expect(await lint('<input placeholder="Email" />')).toHaveLength(1);
		expect(await lint('<button aria-label="Close">{value}</button>')).toHaveLength(1);
		expect(await lint('<a href="/x" title="Home">{value}</a>')).toHaveLength(1);
	});

	it('accepts expressions, punctuation, and attributes nobody reads', async () => {
		expect(await lint('<h1>{value}</h1>')).toEqual([]);
		expect(await lint('<p>{value} · {value}</p>')).toEqual([]);
		expect(await lint('<p>{value} — {value}</p>')).toEqual([]);
		expect(await lint('<input name="email" type="email" autocomplete="email" />')).toEqual([]);
		expect(await lint('<img src="/x.svg" alt={value} />')).toEqual([]);
		expect(await lint('<button aria-label={value}>{value}</button>')).toEqual([]);
	});

	it('does not look at script or style', async () => {
		const [result] = await eslint.lintText(
			`<script lang="ts">\n\tconst text = 'Hello world';\n</script>\n<style>\n\t.a { content: 'Words'; }\n</style>\n<p>{text}</p>\n`,
			{ filePath: 'src/routes/example/+page.svelte' }
		);
		expect(result.messages.filter((m) => m.ruleId === 'projectmagic/no-raw-text')).toEqual([]);
	});
});
