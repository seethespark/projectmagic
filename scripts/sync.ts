// Syncs every project from the command line, outside SvelteKit.
// Usage: node scripts/sync.ts [repo ...]   (reads .env)
import { existsSync, readFileSync } from 'node:fs';
import postgres from 'postgres';
import { fromEnvironment } from '#lib/core/settings.ts';
import { readSetting } from '../src/lib/server/setting-read.ts';
import { appClient, installationToken, tokenClient } from '../src/lib/server/github-client.ts';
import { syncInstallations, syncProject } from '../src/lib/server/sync.ts';

if (existsSync('.env')) process.loadEnvFile('.env');
const env = process.env;
const sql = postgres(env.DATABASE_URL!, { prepare: false, max: 2, onnotice: () => {} });
// The App's id and key are settings (PM94); until a row has one, the old variables.
const setting = async (name: 'github.app_id' | 'github.private_key') =>
	((await readSetting(sql, name, env.TOKEN_ENCRYPTION_KEY!)) ??
		fromEnvironment(
			name,
			(v) => env[v],
			(path) => readFileSync(path, 'utf8')
		)) as string;
const key = await setting('github.private_key');
const appId = await setting('github.app_id');
if (!key || !appId) throw new Error('Set github.app_id and github.private_key (make setting)');
const forInstallation = (id: number) => tokenClient(() => installationToken(appId, key, id));

try {
	console.log(
		`${await syncInstallations(appClient(appId, key), forInstallation, sql)} repositories installed`
	);
	const only = process.argv.slice(2);
	const projects = await sql<
		{ id: string; owner: string; repo: string; installation_id: string; config_json: null }[]
	>`
		select p.project_id as id, p.owner, p.repo, i.github_installation_id as installation_id,
			p.config_json
		from project p join installation i on i.installation_id = p.installation_id
		where p.deleted_at is null and i.deleted_at is null order by p.repo`;
	for (const p of projects) {
		if (only.length && !only.includes(p.repo)) continue;
		try {
			const s = await syncProject(forInstallation(Number(p.installation_id)), sql, {
				id: String(p.id),
				owner: p.owner,
				repo: p.repo,
				config: p.config_json
			});
			console.log(p.repo, JSON.stringify(s));
		} catch (e) {
			await sql`update project set last_error = ${String(e)} where project_id = ${p.id}`;
			console.log(p.repo, 'FAILED', e);
		}
	}
} finally {
	await sql.end();
}
