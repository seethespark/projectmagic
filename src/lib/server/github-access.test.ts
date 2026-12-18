// A person's role in an organisation, as GitHub answers it (BUG21).
import { describe, expect, it, vi } from 'vitest';

vi.mock('./github-app.ts', () => ({ asApp: () => null }));
vi.mock('./user-token.ts', () => ({ userClient: () => null }));

const { githubAccessWith } = await import('./github-access.ts');

const answering = (status: number, body: unknown) =>
	githubAccessWith({
		graphql: async () => ({}) as never,
		rest: async () => ({ body: {} as never, next: null }),
		send: async <T>() => ({ status, body: body as T })
	});

describe('orgRole', () => {
	it('is the role of an active member', async () => {
		expect(await answering(200, { role: 'admin', state: 'active' }).orgRole('o')).toBe('admin');
	});
	it('is null for a pending invitation, or for someone who is not a member', async () => {
		expect(await answering(200, { role: 'admin', state: 'pending' }).orgRole('o')).toBeNull();
		expect(await answering(404, {}).orgRole('o')).toBeNull();
	});
	it('is unknown when GitHub will not tell the App, rather than "not an admin"', async () => {
		expect(
			await answering(403, { message: 'Resource not accessible by integration' }).orgRole('o')
		).toBe('unknown');
	});
});
