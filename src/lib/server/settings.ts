// The running configuration (spec §11.3, PM94): a snapshot of the `setting` table, loaded with the first
// request an instance serves and again after three minutes. A failed refresh keeps the last good one.
// Until the table is there (migrations run after a deploy) a setting is what the environment says.
import * as environment from '$app/env/private';
import { createHash, createPublicKey } from 'node:crypto';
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
import { encrypt } from './crypto.ts';
import { db } from './db.ts';
import { failedAtMost } from './ops.ts';
import { useDefaultTier } from './plan-queries.ts';
import { openValue, readSetting } from './setting-read.ts';
import { m } from '#lib/text.ts';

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

const RETRY_MS = 5_000;

let snapshot: Map<string, unknown> | null = null;
// When the table was last read, and when a read last failed. Neither is set until the first request.
let loadedAt: number | null = null;
let failedAt: number | null = null;
let ready = false;
let loading: Promise<void> | null = null;

/** Forgets the snapshot, for tests. */
export function forgetSettings(): void {
	snapshot = null;
	loadedAt = null;
	failedAt = null;
	ready = false;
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

/** Reads the table into the snapshot. False when it couldn't be read, which leaves what there was. */
async function load(): Promise<boolean> {
	try {
		// A row that can't be made is no reason to read none of them.
		if (mayMakeRows(variable('VERCEL_ENV')))
			await makeRows().catch(async (e) => {
				if (!noTable(e)) await failedAtMost('settings', {}, e);
			});
		const rows = await db()<{ name: string; value_encrypted: string | null }[]>`
			select name, value_encrypted from setting where deleted_at is null`;
		const next = new Map<string, unknown>();
		const bad: string[] = [];
		for (const r of rows) {
			try {
				next.set(r.name, openValue(r.value_encrypted, settingsKey()));
			} catch {
				// Its last good value, or none: never the old variable's, and never at the others' cost.
				bad.push(r.name);
				next.set(r.name, snapshot?.get(r.name) ?? null);
			}
		}
		snapshot = next;
		if (bad.length)
			await failedAtMost(
				'setting value',
				{},
				`Can’t read ${bad.join(', ')}. Set again under Admin → Settings, or with make setting.`
			);
		return true;
	} catch (e) {
		if (noTable(e)) {
			snapshot = null;
			return true;
		}
		await failedAtMost('settings', {}, e);
		return false;
	}
}

/** Loads the snapshot if it is missing or old. Every request waits for this first. False while it has
 * never been read and can't be: nothing then knows how the service is set up. */
export async function loadSettings(now = Date.now()): Promise<boolean> {
	const fresh = loadedAt !== null && now - loadedAt < REFRESH_MS;
	const paused = failedAt !== null && now - failedAt < RETRY_MS;
	if (!fresh && !paused) {
		loading ??= load()
			.then((ok) => {
				if (ok) {
					loadedAt = now;
					ready = true;
				}
				failedAt = ok ? null : now;
			})
			.finally(() => (loading = null));
		await loading;
	}
	return ready || failedAt === null;
}

function current(name: SettingName): unknown {
	if (snapshot?.has(name)) return valueOf(name, snapshot.get(name));
	if ((declared(name) as { elsewhere?: true }).elsewhere) return null;
	// The environment speaks for a missing table or row, never for a read that failed.
	if (!ready && failedAt !== null) return valueOf(name, null);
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
		return await readSetting(db(), name, settingsKey());
	} catch (e) {
		// A row that can't be read is the last good value, or none; a database fault is the caller's.
		// Node's crypto errors have codes too (`ERR_CRYPTO_…`), for a value cut short.
		const { code } = e as { code?: string };
		if (code && !code.startsWith('ERR_')) throw e;
		return snapshot?.get(name) ?? null;
	}
}

/** Whether this deployment may change settings. A preview shares production's database and may not
 * share its key, so what it saved could be unreadable there. */
export const settingsLocked = () => !mayMakeRows(variable('VERCEL_ENV'));

/** Saves a value (null clears it), as `actorId`; the caller audits. False while there is no table. */
export async function putSetting(
	name: SettingName,
	value: unknown,
	actorId: string
): Promise<boolean> {
	if (settingsLocked()) throw new Error('Settings aren’t changed from a preview');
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

/** A setting's name as the page shows it. */
const settingName = (name: SettingName) =>
	(m as unknown as Record<string, () => string>)[`setting_${name.replace('.', '_')}`]();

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
	if (settingsLocked()) return refused(problem('setting.preview'));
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
			return refused(
				problem('setting.incomplete', { missing: missing.map(settingName).join(', ') })
			);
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
	/** Which secret is stored, for comparing with where it came from. */
	hint: Hint | null;
}

export type Hint = { ending: string } | { fingerprint: string };

/** Worked out as the page is read, so no part of a secret is stored or logged. A private key is known
 * by the fingerprint GitHub lists; anything else by its last four characters, if it is long enough
 * that four give little away. */
function hint(name: SettingName, value: string): Hint | null {
	if (name === 'github.private_key') {
		try {
			const der = createPublicKey(value).export({ type: 'spki', format: 'der' });
			return { fingerprint: `SHA256:${createHash('sha256').update(der).digest('base64')}` };
		} catch {
			return null;
		}
	}
	return value.length >= 12 ? { ending: value.slice(-4) } : null;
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
			required: 'required' in d,
			hint: d.kind === 'secret' && value !== null ? hint(d.name, String(value)) : null
		};
	});
}
