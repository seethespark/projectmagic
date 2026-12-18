// Fills a local database with a demo team, its people and two projects (src/lib/server/seed.ts).
// Usage: make seed   (after make migrate; reads DATABASE_URL from the environment or .env)
import { existsSync } from 'node:fs';
import postgres from 'postgres';
import { isLocal, seed, SEED_TEAM } from '#lib/server/seed.ts';

if (!process.env.DATABASE_URL && existsSync('.env')) process.loadEnvFile('.env');
const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is not set');
if (!isLocal(url)) throw new Error('make seed only fills a database on this machine');

const sql = postgres(url, { prepare: false, max: 1, onnotice: () => {} });
try {
	const done = await seed(sql);
	console.log(
		done === 'seeded'
			? `Seeded the team ${SEED_TEAM}: projects orchard and lantern; ada-demo (platform admin), bo-demo (editor), cy-demo (viewer) and Dee Client (dee@example.com, no GitHub account).`
			: `The team ${SEED_TEAM} is there already: nothing changed.`
	);
} finally {
	await sql.end();
}
