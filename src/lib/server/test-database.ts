// For database tests only: each test file gets its own database on TEST_DATABASE_URL's server, named
// `pm_test_<name>`, so files run side by side and the schema keeps its real names (`public` and
// `cache`). TEST_DATABASE_URL must name a server these tests may wipe, as a role that can create
// databases, for example:
//   docker run -d -e POSTGRES_PASSWORD=pm -p 54329:5432 postgres:18
//   TEST_DATABASE_URL=postgresql://postgres:pm@localhost:54329/postgres make test
import { readdirSync, readFileSync } from 'node:fs';
import postgres from 'postgres';
import { vi } from 'vitest';

// Making the schema takes a second or two, and longer while the whole suite runs at once: 5s isn't enough.
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

const url = process.env.TEST_DATABASE_URL;

const named = (name: string) => {
	const u = new URL(url!);
	u.pathname = `/pm_test_${name}`;
	return u.toString();
};

/** A client on this file's own database, or null when TEST_DATABASE_URL isn't set (the tests skip).
 * `max` connections: more for a test that holds transactions open at once. */
export function testSql(name: string, max = 2): postgres.Sql | null {
	if (!url) return null;
	if (!/^[a-z_]+$/.test(name)) throw new Error(`test database name ${name}`);
	return postgres(named(name), { prepare: false, max, onnotice: () => {} });
}

/** Empties the file's database and applies every migration, as `make migrate` would. `before` runs ahead of
 * the migration it is named by, to fill in what that one will find. */
export async function freshSchema(
	name: string,
	sql: postgres.Sql,
	before: Record<string, () => Promise<unknown>> = {}
): Promise<void> {
	const admin = postgres(url!, { prepare: false, max: 1, onnotice: () => {} });
	try {
		await admin.unsafe(`create database pm_test_${name}`);
	} catch (e) {
		if ((e as { code?: string }).code !== '42P04') throw e; // it exists already
	} finally {
		await admin.end();
	}
	await sql.unsafe(
		'drop schema if exists cache cascade; drop schema if exists projectmagic_log cascade; drop schema public cascade; create schema public'
	);
	await sql`create table schema_migration (name text primary key, applied_at timestamptz not null default now())`;
	for (const f of readdirSync('migrations')
		.filter((f) => f.endsWith('.sql'))
		.sort()) {
		await before[f]?.();
		await sql.unsafe(readFileSync(`migrations/${f}`, 'utf8'));
		await sql`insert into schema_migration (name) values (${f})`;
	}
}
