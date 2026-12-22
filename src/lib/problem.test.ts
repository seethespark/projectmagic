// The catalogue and the codes agree (PM92): CI fails on a code with no en-GB message, a message for no
// code, or a message whose parameters aren't all filled.
import { globSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CODE_FORM, CODES, messageId } from '#lib/core/problem.ts';
import { say, sayCode } from '#lib/text.ts';

const catalogue: Record<string, string> = JSON.parse(readFileSync('messages/en-GB.json', 'utf8'));
const paramsOf = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);

/** A sentence written where a code belongs: an answer's reason, a refusal, an error's words. */
const RAW =
	/\b(?:reason|detail|message|done):\s*(?:\w+ \? )?['`"][A-Z][^'`"]* |\berror\(\d{3}, ['`"]|new (?:Write|Splice)Error\(['`"]/g;
/** Not a person's words: a commit's message, what GitHub is asked to do, a programming mistake, and the
 * admin's attention list and a status's reason, which PM93 moves with the pages that show them. */
const NOT_YET = [
	'src/hooks.server.ts',
	'src/lib/core/ops.ts',
	'src/lib/core/status.ts',
	'src/lib/server/init-repo.ts'
];

describe('the server’s errors', () => {
	it('are codes, never a sentence in the code', () => {
		const found = globSync('src/**/*.ts')
			.filter((f) => !/\.(test|e2e)\.ts$|paraglide/.test(f) && !NOT_YET.includes(f))
			.flatMap((f) => [...readFileSync(f, 'utf8').matchAll(RAW)].map((m) => `${f}: ${m[0]}`));
		expect(found).toEqual([]);
	});
});

describe('error codes and their messages', () => {
	it('are well formed and registered once', () => {
		for (const code of CODES) expect(code, code).toMatch(CODE_FORM);
		expect(new Set(CODES).size).toBe(CODES.length);
	});

	it('have an en-GB message for every code, and no error message without a code', () => {
		for (const code of CODES) expect(catalogue[messageId(code)], code).toBeTypeOf('string');
		const ids = new Set(CODES.map(messageId));
		const orphans = Object.keys(catalogue).filter(
			(k) => k.startsWith('error_') && k !== 'error_unknown' && !ids.has(k)
		);
		expect(orphans).toEqual([]);
	});

	it('fill in every parameter a message names', () => {
		for (const code of CODES) {
			const names = paramsOf(catalogue[messageId(code)]);
			const text = say({ code, params: Object.fromEntries(names.map((n) => [n, `<${n}>`])) });
			for (const n of names) expect(text, code).toContain(`<${n}>`);
			expect(text, code).not.toMatch(/\{\w+\}|undefined/);
		}
	});

	it('don’t compile without what the message needs', () => {
		// @ts-expect-error A code whose message names a parameter needs it (#189’s review).
		expect(sayCode('form.type_to_confirm')).toContain('undefined');
		// @ts-expect-error And by its own name.
		expect(sayCode('form.type_to_confirm', { slug: 'acme' })).toContain('undefined');
		expect(sayCode('form.type_to_confirm', { text: 'acme' })).toBe('Type acme exactly to confirm.');
	});

	it('says something for a code it doesn’t know', () => {
		expect(say({ code: 'no.such' as never })).toBe(catalogue.error_unknown);
	});
});
