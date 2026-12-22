// Sets one service setting from standard input (PM94), for a new installation or one locked out:
//   make setting NAME=github.client_id
// Needs DATABASE_URL and TOKEN_ENCRYPTION_KEY, from the environment or .env. Instances already running
// pick the value up within three minutes.
import { existsSync, readFileSync } from 'node:fs';
import postgres from 'postgres';
import { declared, isSettingName, parseInput } from '#lib/core/settings.ts';
import { encrypt } from '#lib/server/crypto.ts';

if (!process.env.DATABASE_URL && existsSync('.env')) process.loadEnvFile('.env');
const { DATABASE_URL: url, TOKEN_ENCRYPTION_KEY: key } = process.env;
const name = process.argv[2];
const fail = (why: string) => {
	console.error(why);
	process.exit(1);
};
if (!url || !key) fail('Set DATABASE_URL and TOKEN_ENCRYPTION_KEY.');
if (!isSettingName(name) || 'elsewhere' in declared(name)!) fail(`No setting named ${name}.`);
if (process.stdin.isTTY) console.error('Type or paste the value, then Ctrl-D:');
const parsed = parseInput(name as never, readFileSync(0, 'utf8'));
if (!parsed.ok) fail(`That isn't a value ${name} takes.`);
else {
	const sql = postgres(url!, { prepare: false, max: 1 });
	const sealed = encrypt(JSON.stringify(parsed.value), key!);
	await sql`
		insert into setting (name, value_encrypted) values (${name}, ${sealed})
		on conflict (name) where deleted_at is null do update set
			value_encrypted = excluded.value_encrypted, updated_by_account_id = null,
			value_changed_at = clock_timestamp()`;
	await sql.end();
	console.log(`${name} is set.`);
}
