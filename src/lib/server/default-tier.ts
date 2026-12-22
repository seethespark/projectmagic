// The tier new teams start on. Encrypted as a setting, so SQL can't read it: queries take it from here
// (PM94; docs/data-design-2.md §1).
import type { Sql } from 'postgres';
import { stored } from './settings.ts';

export async function defaultTierId(sql: Sql): Promise<string | null> {
	const value = await stored('default_tier');
	if (value !== undefined) return value as string | null;
	const [r] = await sql<{ value_json: string }[]>`
		select value_json from platform_setting where key = 'default_tier'`;
	return r?.value_json ?? null;
}
