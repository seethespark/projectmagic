// A repository that has never been synced (BUG11): its first read is running, or has failed. Until
// one succeeds nothing is known about it, so no page may say it has no backlog.

export interface Read {
	lastSyncAt: string | null;
	lastError: string | null;
}

export const firstRead = (p: Read): 'reading' | 'failed' | 'done' =>
	p.lastSyncAt ? 'done' : p.lastError ? 'failed' : 'reading';
