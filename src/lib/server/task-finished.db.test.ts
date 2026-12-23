import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { freshSchema, testSql } from './test-database.ts';
import { saveFinished, storedFinished } from './task-finished.ts';

const sql = testSql('task_finished');
vi.mock('./db.ts', () => ({ db: () => sql }));

describe.skipIf(!sql)('finished task dates', () => {
	let project: string;
	beforeAll(async () => {
		await freshSchema('task_finished', sql!);
		const [t] = await sql!`
			insert into tenant (slug, name, status) values ('acme', 'Acme', 'active') returning tenant_id`;
		const [i] = await sql!`
			insert into installation (github_installation_id, tenant_id, github_account_login)
			values (1, ${t.tenant_id}, 'acme') returning installation_id`;
		[{ project_id: project }] = await sql!`
			insert into project (github_repo_id, owner, repo, tenant_id, installation_id)
			values (1, 'acme', 'r', ${t.tenant_id}, ${i.installation_id}) returning project_id`;
	});
	afterAll(() => sql!.end());

	const row = {
		id: 'TASK-1',
		finishedAt: '2026-01-02T03:04:05.000Z',
		approximate: true,
		commitOid: null,
		prNumber: null
	};

	it('stores a date once, and takes it away again', async () => {
		const undated = { ...row, id: 'TASK-2', finishedAt: null, approximate: false };
		await saveFinished(sql!, project, { add: [row, undated], remove: [] });
		// A second sync that raced this one changes nothing.
		await saveFinished(sql!, project, { add: [{ ...row, finishedAt: null }], remove: [] });
		expect(await storedFinished(sql!, project)).toEqual([row, undated]);
		await saveFinished(sql!, project, { add: [], remove: ['TASK-1'] });
		expect(await storedFinished(sql!, project)).toEqual([undated]);
	});

	it('adds the flag switched off', async () => {
		expect(await sql!`select enabled from feature_flag where key = 'backlog_md'`).toEqual([
			{ enabled: false }
		]);
	});
});
