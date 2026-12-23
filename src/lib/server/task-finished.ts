// The stored finish dates of a project's Backlog.md tasks (specs/backlog-md.md §3).
import type postgres from 'postgres';
import type { FinishedRow, planFinished } from '#lib/core/task-dating.ts';

type Sql = postgres.Sql;

export async function storedFinished(sql: Sql, projectId: string): Promise<FinishedRow[]> {
	const rows = await sql<
		{
			item_id: string;
			finished_at: Date | null;
			is_approximate: boolean;
			commit_oid: string | null;
			pr_number: number | null;
		}[]
	>`select item_id, finished_at, is_approximate, commit_oid, pr_number
		from cache.task_finished where project_id = ${projectId} order by item_id`;
	return rows.map((r) => ({
		id: r.item_id,
		finishedAt: r.finished_at?.toISOString() ?? null,
		approximate: r.is_approximate,
		commitOid: r.commit_oid,
		prNumber: r.pr_number
	}));
}

export async function saveFinished(
	sql: Sql,
	projectId: string,
	plan: ReturnType<typeof planFinished>
): Promise<void> {
	await sql.begin(async (tx) => {
		if (plan.remove.length)
			await tx`delete from cache.task_finished
				where project_id = ${projectId} and item_id in ${tx(plan.remove)}`;
		const rows = plan.add.map((r) => ({
			project_id: projectId,
			item_id: r.id,
			finished_at: r.finishedAt,
			is_approximate: r.approximate,
			commit_oid: r.commitOid,
			pr_number: r.prNumber
		}));
		// A date already stored stays as it is.
		if (rows.length) await tx`insert into cache.task_finished ${tx(rows)} on conflict do nothing`;
	});
}

/** Carries stored dates over to the ids their tasks have now. */
export async function renameFinished(
	sql: Sql,
	projectId: string,
	renamed: Map<string, string>
): Promise<void> {
	if (!renamed.size) return;
	await sql.begin(async (tx) => {
		for (const [from, to] of renamed)
			await tx`update cache.task_finished set item_id = ${to}
				where project_id = ${projectId} and item_id = ${from}`;
	});
}
