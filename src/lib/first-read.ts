// A repository that has never been synced (BUG11): its first read is running, or has failed. Until
// one succeeds nothing is known about it, so no page may say it has no backlog.

export interface Read {
	lastSyncAt: string | null;
	lastError: string | null;
	/** A sync is running now, where that is known: a failed first read being tried again. */
	syncing?: boolean;
}

export const firstRead = (p: Read): 'reading' | 'failed' | 'done' =>
	p.lastSyncAt ? 'done' : p.lastError && !p.syncing ? 'failed' : 'reading';
