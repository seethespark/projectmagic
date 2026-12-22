import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { EVENTS } from './events.ts';

const spec = readFileSync('spec.md', 'utf8');
const signals = spec
	.split('**Success signal (PM97).**')
	.slice(1)
	.map((s) => s.split('\n\n')[0]);

it('names each event in the spec, as the signal of a feature (PM97)', () => {
	for (const event of Object.keys(EVENTS))
		expect(signals.join('\n'), event).toContain(`\`${event}\``);
});

it('gives every feature section its signal, before its threats', () => {
	const sections = spec.split(/^(?=##+ )/m).filter((s) => s.includes('**Threats (STRIDE'));
	for (const s of sections) expect(s, s.split('\n')[0]).toContain('**Success signal (PM97).**');
});
