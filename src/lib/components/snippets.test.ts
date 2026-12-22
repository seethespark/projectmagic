import { globSync, readFileSync } from 'node:fs';
import { parse } from 'acorn';
import { compile } from 'svelte/compiler';
import { describe, expect, it } from 'vitest';

// Snippets in sibling elements compile into one scope on the server, where a later one of the same
// name silently replaces the earlier: the page then shows the wrong words.
function clashes(code: string): string[] {
	const found: string[] = [];
	const walk = (node: unknown) => {
		if (!node || typeof node !== 'object') return;
		if (Array.isArray(node)) {
			const names = node.filter((n) => n?.type === 'FunctionDeclaration').map((n) => n.id.name);
			found.push(...names.filter((name, i) => names.indexOf(name) !== i));
		}
		Object.values(node).forEach(walk);
	};
	walk(parse(code, { ecmaVersion: 'latest', sourceType: 'module' }));
	return [...new Set(found)];
}

const compiled = (source: string) => clashes(compile(source, { generate: 'server' }).js.code);

describe('snippets', () => {
	it('that share a name in sibling elements are caught', () => {
		expect(compiled('<p>{#snippet a()}1{/snippet}</p><p>{#snippet a()}2{/snippet}</p>')).toEqual([
			'a'
		]);
	});

	it('never share a name where one would replace another', () => {
		const files = globSync('src/**/*.svelte');
		expect(files.length).toBeGreaterThan(50);
		expect(
			files.flatMap((file) =>
				compiled(readFileSync(file, 'utf8')).map((name) => `${file}: ${name}`)
			)
		).toEqual([]);
	});
});
