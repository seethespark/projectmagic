// The refresh button (BUG19): a refresh within a minute of the last sync is skipped, and says so.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const synced: string[] = [];
vi.mock('#lib/server/sync-runner.ts', () => ({
	syncNow: async (id: string) => void synced.push(id)
}));

const { POST } = await import('./+server.ts');
const { REFRESH_GAP_MS } = await import('#lib/core/ops.ts');

const press = (lastSyncAt: string | null) =>
	POST({
		locals: { project: { id: 'p1', lastSyncAt } },
		request: new Request('https://pm.test/p/web/sync', {
			method: 'POST',
			headers: { accept: 'application/json', referer: 'https://pm.test/p/web' }
		}),
		url: new URL('https://pm.test/p/web/sync')
	} as never) as Promise<Response>;

describe('refresh', () => {
	beforeEach(() => void (synced.length = 0));

	it('syncs when the last sync was a while ago, or never', async () => {
		await press(new Date(Date.now() - REFRESH_GAP_MS - 1000).toISOString());
		await press(null);
		expect(synced).toEqual(['p1', 'p1']);
	});

	it('skips a refresh straight after a sync, and says why', async () => {
		const res = await press(new Date(Date.now() - 5000).toISOString());
		expect(synced).toEqual([]);
		expect(await res.json()).toEqual({ note: 'Synced less than a minute ago, so not again yet.' });
	});
});
