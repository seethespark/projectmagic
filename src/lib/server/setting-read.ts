// One setting's value as the table has it, for `settings.ts` and for the scripts, which run outside
// SvelteKit (PM94).
import type { Sql } from 'postgres';
import { decrypt } from './crypto.ts';

export const openValue = (sealed: string | null, key: string): unknown =>
	sealed === null ? null : JSON.parse(decrypt(sealed, key));

/** `undefined` while there is no table or no row, so the caller can look where the value was before. */
export async function readSetting(sql: Sql, name: string, key: string): Promise<unknown> {
	try {
		const [r] = await sql<{ value_encrypted: string | null }[]>`
			select value_encrypted from setting where name = ${name} and deleted_at is null`;
		return r ? openValue(r.value_encrypted, key) : undefined;
	} catch (e) {
		if ((e as { code?: string }).code === '42P01') return undefined;
		throw e;
	}
}
