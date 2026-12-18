// Ids outside the database (PM91, docs/data-design.md §5.2, features.md *Identifiers*). Keys are
// UUIDv7; wherever one is shown or sent, it is a registered prefix and 26 Crockford base32 characters,
// as plinth's `ids` writes them. Only the canonical form parses, and a wrong prefix is refused.

const PREFIX = {
	account: 'acc',
	tenant: 'ten',
	project: 'prj',
	installation: 'ins',
	invitation: 'inv',
	tier: 'tie',
	errorGroup: 'err',
	checkout: 'chk'
} as const;

export type IdKind = keyof typeof PREFIX;

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Whether text is a uuid as Postgres writes one: lowercase, hyphenated. */
export const isUuid = (text: unknown): text is string =>
	typeof text === 'string' && UUID.test(text);

export function formatId(kind: IdKind, uuid: string): string {
	let n = BigInt('0x' + uuid.replaceAll('-', ''));
	let out = '';
	for (let i = 0; i < 26; i++) {
		out = ALPHABET[Number(n & 31n)] + out;
		n >>= 5n;
	}
	return `${PREFIX[kind]}_${out}`;
}

/** The uuid an id names, or null if it isn't one of this kind's, in canonical form. */
export function parseId(kind: IdKind, text: unknown): string | null {
	if (typeof text !== 'string') return null;
	const prefix = `${PREFIX[kind]}_`;
	if (text.length !== prefix.length + 26 || !text.startsWith(prefix)) return null;
	const body = text.slice(prefix.length);
	if (body[0] > '7') return null;
	let n = 0n;
	for (const c of body) {
		const v = ALPHABET.indexOf(c);
		if (v < 0) return null;
		n = (n << 5n) | BigInt(v);
	}
	const hex = n.toString(16).padStart(32, '0');
	return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
