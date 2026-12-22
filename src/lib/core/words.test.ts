import { describe, expect, it } from 'vitest';
import { splitSlots } from './words.ts';

describe('splitSlots', () => {
	const hello = (p: { who: string }) => `Hello ${p.who}, welcome.`;

	it('splits a sentence around its slots', () => {
		expect(splitSlots(hello, ['who'])).toEqual([
			{ text: 'Hello ' },
			{ slot: 'who' },
			{ text: ', welcome.' }
		]);
	});

	it('keeps the order the sentence puts them in', () => {
		const swapped = (p: { a: string; b: string }) => `${p.b} then ${p.a}`;
		expect(splitSlots(swapped, ['a', 'b'])).toEqual([
			{ slot: 'b' },
			{ text: ' then ' },
			{ slot: 'a' }
		]);
	});

	it('passes other values through to the message', () => {
		const count = (p: { n: number; link: string }) => `${p.n} waiting: ${p.link}`;
		expect(splitSlots(count, ['link'], { n: 2 })).toEqual([
			{ text: '2 waiting: ' },
			{ slot: 'link' }
		]);
	});
});
