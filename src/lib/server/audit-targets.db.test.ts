// Audit targets in words on a team's Audit page (PM81), against a real Postgres, with entries
// written by the real actions: a removed member, a connected and a disconnected installation,
// and another team's member, project and installation, which must stay blank.
// Skipped unless TEST_DATABASE_URL names a database this test may wipe, for example:
//   docker run -d -e POSTGRES_PASSWORD=pm -p 54329:5432 postgres:18
//   TEST_DATABASE_URL=postgresql://postgres:pm@localhost:54329/postgres npx vitest --run audit-targets.db
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { freshSchema, testSql } from './test-database.ts';

const sql = testSql('audit_targets');
vi.mock('./db.ts', () => ({ db: () => sql }));
vi.mock('@vercel/functions', () => ({
	waitUntil: (p: Promise<unknown>) => void p.catch(() => {})
}));
vi.mock('$app/env/private', () => ({
	BOOTSTRAP_ADMIN_GITHUB_LOGIN: 'Boss',
	INFERENCE_DAILY_TOKEN_LIMIT: 50000,
	BILLING_PROVIDER: 'stub',
	BILLING_STUB: '1',
	VERCEL_ENV: undefined,
	CRON_SECRET: 'x',
	GITHUB_APP_ID: '1',
	GITHUB_APP_PRIVATE_KEY: 'k',
	GITHUB_WEBHOOK_SECRET: 's',
	TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64')
}));

describe.skipIf(!sql)('audit targets in words (PM81)', () => {
	afterAll(() => sql?.end());

	let platform: typeof import('./platform.ts');
	let tenants: typeof import('./tenants.ts');
	let members: typeof import('./members.ts');
	let installations: typeof import('./installations.ts');
	let team: string;
	let actor: string;
	let removed: string;
	let project: string;
	let other: { user: string; tenant: string; project: string; installation: string };

	beforeAll(async () => {
		await freshSchema('audit_targets', sql!);
		platform = await import('./platform.ts');
		tenants = await import('./tenants.ts');
		members = await import('./members.ts');
		installations = await import('./installations.ts');

		// A team made by the real action, with its admin.
		const [sam] =
			await sql!`insert into account (github_id, github_login, platform_role, refresh_token_enc)
			values (1, 'sam', 'admin', 'x') returning account_id as id`;
		actor = String(sam.id);
		const made = await tenants.createTenant(actor, 'Acme', 'acme', 'active');
		if (!made.ok) throw new Error(made.reason);
		team = made.tenant.id;

		// A member, since removed by the real action: the membership is deleted in the same
		// transaction, so the lookup must still find them.
		const [mel] = await sql!`insert into account (github_id, github_login, refresh_token_enc)
			values (2, 'mel', 'x') returning account_id as id`;
		removed = String(mel.id);
		await sql!`insert into tenant_membership (tenant_id, account_id, role, source)
			values (${team}, ${removed}, 'member', 'github')`;
		const r = await members.removeMember(team, actor, removed);
		if (!r.ok) throw new Error(String(r.problem));

		// An installation, connected (the route records the account in the entry) then
		// disconnected by the real action, which clears its team.
		const [inst] =
			await sql!`insert into installation (github_installation_id, tenant_id, github_account_login)
			values (99, ${team}, 'acme') returning installation_id as id`;
		await tenants.audit(team, actor, 'installation.connected', 'installation:99', {
			account: 'acme'
		});
		const [proj] =
			await sql!`insert into project (github_repo_id, owner, repo, installation_id, tenant_id)
			values (10, 'acme', 'web', ${inst.id}, ${team}) returning project_id as id`;
		project = String(proj.id);
		await tenants.audit(team, actor, 'access.role', `project:${project}`, { role: 'editor' });
		if (!(await installations.disconnect(team, 99))) throw new Error('disconnect failed');
		await tenants.audit(team, actor, 'installation.disconnected', 'installation:99', {
			account: 'acme'
		});

		// Another team's member, project and installation, named by this team's entries: blank.
		const [ned] = await sql!`insert into account (github_id, github_login, refresh_token_enc)
			values (3, 'ned', 'x') returning account_id as id`;
		const otherMade = await tenants.createTenant(String(ned.id), 'Other', 'other', 'active');
		if (!otherMade.ok) throw new Error(otherMade.reason);
		const [otherInst] =
			await sql!`insert into installation (github_installation_id, tenant_id, github_account_login)
			values (100, ${otherMade.tenant.id}, 'other') returning installation_id as id`;
		const [otherProj] =
			await sql!`insert into project (github_repo_id, owner, repo, installation_id, tenant_id)
			values (11, 'other', 'app', ${otherInst.id}, ${otherMade.tenant.id}) returning project_id as id`;
		other = {
			user: String(ned.id),
			tenant: otherMade.tenant.id,
			project: String(otherProj.id),
			installation: String(otherInst.id)
		};
		await tenants.audit(team, actor, 'member.removed', `user:${other.user}`, null);
		await tenants.audit(team, actor, 'access.role', `project:${other.project}`, null);
		// An older installation entry, before the account was recorded: stays blank.
		await tenants.audit(team, actor, 'installation.disconnected', 'installation:100', null);
	});

	it('names members, projects, installations and logins inside the team, and nothing else', async () => {
		const rows = await platform.auditLog(team, 300);
		const targets = await platform.auditTargets(team, rows);
		// The removed member still resolves, though their membership is deleted.
		expect(targets[`user:${removed}`]).toBe('mel');
		expect(targets[`project:${project}`]).toBe('web');
		// Both installation entries name the account from their own data.
		expect(targets['installation:99']).toBe('acme');
		// Another team's member and project stay blank, and so does an installation entry with
		// no account recorded.
		expect(targets[`user:${other.user}`]).toBeUndefined();
		expect(targets[`project:${other.project}`]).toBeUndefined();
		expect(targets['installation:100']).toBeUndefined();
	});
});
