// A sentence with markup inside it (a link, a name in bold) stays one message in the catalogue, so a
// translator can move the parts. Each slot is a parameter; the sentence is cut where it lands (PM93).

export type Piece = { text: string; slot?: undefined } | { slot: string; text?: undefined };

/** A character no message holds (Unicode private use), marking where a slot landed. */
const MARK = '\uE000';

export function splitSlots<I extends Record<string, unknown>>(
	message: (inputs: I) => string,
	slots: readonly string[],
	values: Record<string, unknown> = {}
): Piece[] {
	const inputs = { ...values };
	for (const slot of slots) inputs[slot] = `${MARK}${slot}${MARK}`;
	return message(inputs as I)
		.split(MARK)
		.flatMap((part, i): Piece[] => (i % 2 ? [{ slot: part }] : part ? [{ text: part }] : []));
}
