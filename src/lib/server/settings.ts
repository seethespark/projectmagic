// The running configuration (spec §11.3, PM94): a snapshot of the `setting` table, loaded with the first
// request an instance serves and again after three minutes. A failed refresh keeps the last good one.
// Until the table is there (migrations run after a deploy) a setting is what the environment says.
import * as environment from '$app/env/private';
import { readFileSync } from 'node:fs';
import {
	declared,
	DECLARED,
	fromEnvironment,
	isFeature,
	mayMakeRows,
	missingFor,
	parseInput,
	valueOf,
	type Feature,
	type SettingName
} from '#lib/core/settings.ts';
import { problem, type Problem } from '#lib/core/problem.ts';
import { write } from './actor.ts';
import { decrypt, encrypt } from './crypto.ts';
import { db } from './db.ts';
import { failed } from './ops.ts';
import { useDefaultTier } from './plan-queries.ts';

const REFRESH_MS = 3 * 60_000;

/** A variable by name. A test's mock of the environment throws for one it doesn't name. */
function variable(name: string): string | undefined {
	try {
		const v = (environment as Record<string, unknown>)[name];
		return v === undefined || v === null ? undefined : String(v);
	} catch {
		return undefined;
	}
}
const keyFile = (path: string) => readFileSync(path, 'utf8');
const settingsKey = () => variable('TOKEN_ENCRYPTION_KEY')!;
const seal = (value: unknown) =>
	value === null ? null : encrypt(JSON.stringify(value), settingsKey());
const open = (sealed: string | null): unknown =>
	sealed === null ? null : JSON.parse(decrypt(sealed, settingsKey()));

let snapshot: Map<string, unknown> | null = null;
let loadedAt: number | null = null;
let loading: Promise<void> | null = null;

/** Forgets the snapshot, for tests. */
export function forgetSettings(): void {
	snapshot = null;
	loadedAt = null;
}

const noTable = (e: unknown) => (e as { code?: string }).code === '42P01';

/** The first value of a row that isn't there yet: from the old variable, or, for the three that were in
 * `platform_setting`, from the old row. */
async function firstValue(name: SettingName): Promise<unknown> {
	if (name === 'signup' || name === 'alerts' || name === 'default_tier') {
		const [old] = await db()<{ value_json: unknown }[]>`
			select value_json from platform_setting where key = ${name}`;
		return old?.value_json ?? null;
	}
	return fromEnvironment(name, variable, keyFile);
}

async function makeRows(): Promise<void> {
	const have = new Set(
		(await db()<{ name: string }[]>`select name from setting where deleted_at is null`).map(
			(r) => r.name
		)
	);
	for (const d of DECLARED) {
		if (have.has(d.name)) continue;
		// In the one insert that makes the row, and never into a row that exists.
		await write`
			insert into setting (name, value_encrypted) values (${d.name}, ${seal(await firstValue(d.name))})
			on conflict (name) where deleted_at is null do nothing`;
	}
}

async function load(): Promise<void> {
	try {
		if (mayMakeRows(variable('VERCEL_ENV'))) await makeRows();
		const rows = await db()<{ name: string; value_encrypted: string | null }[]>`
			select name, value_encrypted from setting where deleted_at is null`;
		snapshot = new Map(rows.map((r) => [r.name, open(r.value_encrypted)]));
	} catch (e) {
		if (noTable(e)) snapshot = null;
		else await failed('settings', {}, e);
	}
}

/** Loads the snapshot if it is missing or old. Every request waits for this first. */
export async function loadSettings(now = Date.now()): Promise<void> {
	if (loadedAt !== null && now - loadedAt < REFRESH_MS) return;
	loading ??= load().finally(() => {
		loadedAt = now;
		loading = null;
	});
	await loading;
}

function current(name: SettingName): unknown {
	if (snapshot?.has(name)) return valueOf(name, snapshot.get(name));
	if ((declared(name) as { elsewhere?: true }).elsewhere) return null;
	return valueOf(name, fromEnvironment(name, variable, keyFile));
}

export const text = (name: SettingName): string | null => current(name) as string | null;
export const number = (name: 'inference.daily_token_limit'): number => current(name) as number;
export const isOn = (feature: Feature): boolean => current(feature) === 'on';

/** The key that signs the session cookie, Slack's round trips and email links. */
export function sessionSecret(): string {
	const secret = text('session.secret');
	if (!secret) throw new Error('The session secret is not set (make setting NAME=session.secret)');
	return secret;
}

/** A value read from the table now, for what a page shows and changes; `undefined` while there is no
 * table or row, so the caller reads where it was before. */
export async function stored(name: SettingName): Promise<unknown> {
	try {
		const [r] = await db()<{ value_encrypted: string | null }[]>`
			select value_encrypted from setting where name = ${name} and deleted_at is null`;
		return r ? open(r.value_encrypted) : undefined;
	} catch (e) {
		if (noTable(e)) return undefined;
		throw e;
	}
}

/** Saves a value (null clears it), as `actorId`; the caller audits. False while there is no table. */
export async function putSetting(
	name: SettingName,
	value: unknown,
	actorId: string
): Promise<boolean> {
	try {
		const sealed = seal(value);
		await write`
			insert into setting (name, value_encrypted, updated_by_account_id)
			values (${name}, ${sealed}, ${actorId})
			on conflict (name) where deleted_at is null do update set
				value_encrypted = excluded.value_encrypted,
				updated_by_account_id = excluded.updated_by_account_id,
				value_changed_at = clock_timestamp()`;
	} catch (e) {
		if (noTable(e)) return false;
		throw e;
	}
	snapshot?.set(name, value);
	return true;
}

useDefaultTier(async (sql, before) => {
	const value = await stored('default_tier');
	return value === undefined ? before(sql) : (value as string | null);
});

export type Changed = { ok: true } | { ok: false; problem: Problem };

const refused = (p: Problem): Changed => ({ ok: false, problem: p });

/** An admin's change on the settings page: `raw` as typed, or null to clear it. */
export async function changeSetting(
	name: SettingName,
	raw: string | null,
	actorId: string
): Promise<Changed> {
	const d = declared(name) as { required?: true; elsewhere?: true };
	if (d.elsewhere) return refused(problem('setting.unknown'));
	let value: string | number | null = null;
	if (raw === null) {
		if (d.required) return refused(problem('setting.required'));
	} else {
		const parsed = parseInput(name, raw);
		if (!parsed.ok) return refused(problem('setting.invalid'));
		value = parsed.value;
	}
	// Against the table as it is now, not as it was up to three minutes ago.
	loadedAt = null;
	await loadSettings();
	if (isFeature(name) && value === 'on') {
		const missing = missingFor(name, current);
		if (missing.length)
			return refused(problem('setting.incomplete', { missing: missing.join(', ') }));
	}
	if (!(await putSetting(name, value, actorId))) return refused(problem('setting.no_table'));
	// Who and which, never what.
	const action = value === null ? 'platform.setting.cleared' : 'platform.setting.set';
	await db()`insert into audit_entry (actor_account_id, action, target, data_json)
		values (${actorId}, ${action}, ${`setting:${name}`}, ${db().json({})})`;
	return { ok: true };
}

export interface SettingRow {
	name: SettingName;
	kind: string;
	choices: readonly string[] | null;
	/** Never a secret's: only whether it is set. */
	value: string | null;
	set: boolean;
	required: boolean;
}

/** The list for the settings page. */
export async function settingRows(): Promise<SettingRow[]> {
	loadedAt = null;
	await loadSettings();
	return DECLARED.filter((d) => !('elsewhere' in d)).map((d) => {
		const value = current(d.name);
		return {
			name: d.name,
			kind: d.kind,
			choices: 'choices' in d ? d.choices : null,
			value: d.kind === 'secret' || value === null ? null : String(value),
			set: value !== null,
			required: 'required' in d
		};
	});
}
