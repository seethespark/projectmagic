import type { RequestEvent } from '@sveltejs/kit';
import { describe, expect, it, vi } from 'vitest';
import { refuse } from './refused.ts';

const event = (over: object = {}, accept = 'text/html', method = 'GET') => {
	const fetch = vi.fn<(path: string) => Promise<Response>>(
		async () => new Response('<h1>Not found</h1>', { status: 404 })
	);
	return {
		fetch,
		isDataRequest: false,
		isSubRequest: false,
		url: new URL('http://x/p/secret'),
		request: new Request('http://x/p/secret', { method, headers: { accept } }),
		...over
	} as unknown as RequestEvent & { fetch: typeof fetch };
};

describe('a refused page (BUG5)', () => {
	it('shows the error page with the refusal’s status, and never says what was asked for', async () => {
		const e = event();
		const r = await refuse(e, 'not-found');
		expect(r.status).toBe(404);
		expect(await r.text()).toContain('Not found');
		expect(r.headers.get('cache-control')).toContain('no-store');
		expect(e.fetch.mock.calls[0][0]).toBe('/refused/not-found');
	});
	it.each([
		['a form', event({}, 'text/html', 'POST')],
		['an image', event({}, 'image/*')],
		['a navigation’s data', event({ isDataRequest: true })],
		['the app’s own request', event({ isSubRequest: true })]
	])('refuses %s plainly', async (_, e) => {
		await expect(refuse(e, 'project')).rejects.toMatchObject({ status: 403 });
		expect(e.fetch).not.toHaveBeenCalled();
	});
	it.each([
		['fails', async () => new Response('', { status: 500 })],
		['can’t be asked for', () => Promise.reject(new Error('aborted'))]
	])('still refuses when the error page %s', async (_, fetch) => {
		await expect(refuse(event({ fetch }), 'not-found')).rejects.toMatchObject({ status: 404 });
	});
});
