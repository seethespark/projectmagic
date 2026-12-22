// Who is changing the database (PM90, docs/data-design.md §6). Every change to an entity goes through
// `change` or `write`, which tell the shadow logs' trigger the person behind it for that transaction. The
// person is the request's, kept beside it in an AsyncLocalStorage; the sync, the cron and a webhook have none.
import { AsyncLocalStorage } from 'node:async_hooks';
import type { ParameterOrFragment, Row, RowList, TransactionSql } from 'postgres';
import { db } from './db.ts';

const scope = new AsyncLocalStorage<{ actor: string | null }>();

/** Runs `fn`, and whatever it starts, as this person, or as nobody. */
export const actAs = <T>(actor: string | null, fn: () => T): T => scope.run({ actor }, fn);

/** Says who the current request turned out to be, once its session or signature has been read. */
export function setActor(actor: string | null): void {
	const s = scope.getStore();
	if (s) s.actor = actor;
}

export const currentActor = (): string | null => scope.getStore()?.actor ?? null;

/** A transaction that changes entities. */
export function change<T>(fn: (tx: TransactionSql) => T | Promise<T>): Promise<Awaited<T>> {
	const actor = currentActor();
	return db().begin(async (tx) => {
		if (actor) await tx`select set_config('app.modified_by', ${actor}, true)`;
		return fn(tx);
	}) as Promise<Awaited<T>>;
}

/** One statement that changes an entity: `` write`update tenant …` ``. */
export async function write<T extends readonly (object | undefined)[] = Row[]>(
	strings: TemplateStringsArray,
	...values: ParameterOrFragment<never>[]
): Promise<RowList<T>> {
	return currentActor()
		? change(async (tx) => await tx<T>(strings, ...values))
		: await db()<T>(strings, ...values);
}
