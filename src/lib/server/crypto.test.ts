import { describe, expect, it } from 'vitest';
import { decrypt, encrypt, sameSecret, sign, unsign } from './crypto.ts';
import { readSession, sessionValue } from './session.ts';

const key = Buffer.alloc(32, 7).toString('base64');

describe('sign and unsign', () => {
	it('round-trips and rejects tampering', () => {
		const s = sign('42:1700000000', 'secret');
		expect(unsign(s, 'secret')).toBe('42:1700000000');
		expect(unsign(s, 'other')).toBeNull();
		expect(unsign(s.replace('42', '43'), 'secret')).toBeNull();
		expect(unsign('no-signature', 'secret')).toBeNull();
	});
});

describe('encrypt and decrypt', () => {
	it('round-trips with a fresh IV each time, and refuses a changed ciphertext', () => {
		const a = encrypt('ghr_refresh', key);
		expect(a).not.toBe(encrypt('ghr_refresh', key));
		expect(decrypt(a, key)).toBe('ghr_refresh');
		const [iv, tag, data] = a.split('.');
		const flipped = Buffer.from(data, 'base64url');
		flipped[0] ^= 1;
		expect(() => decrypt([iv, tag, flipped.toString('base64url')].join('.'), key)).toThrow();
	});
});

describe('the session cookie', () => {
	const now = Date.UTC(2026, 9, 14);
	it('carries the user id for thirty days', () => {
		const id = '0193d1e2-7c4a-7b3e-9f00-0123456789ab';
		const v = sessionValue(id, 'secret', now);
		expect(v.startsWith('acc_')).toBe(true); // the account's formatted id (PM91)
		expect(readSession(v, 'secret', now)).toBe(id);
		expect(readSession(v, 'secret', now + 29 * 86_400_000)).toBe(id);
		expect(readSession(v, 'secret', now + 31 * 86_400_000)).toBeNull();
		expect(readSession(v, 'wrong', now)).toBeNull();
		expect(readSession(undefined, 'secret', now)).toBeNull();
	});
});

describe('sameSecret (BUG18)', () => {
	it('matches only the same secret, whatever the lengths', () => {
		expect(sameSecret('Bearer abc', 'Bearer abc')).toBe(true);
		expect(sameSecret('Bearer abd', 'Bearer abc')).toBe(false);
		expect(sameSecret('', 'Bearer abc')).toBe(false);
		expect(sameSecret('Bearer abc and more', 'Bearer abc')).toBe(false);
	});
});
