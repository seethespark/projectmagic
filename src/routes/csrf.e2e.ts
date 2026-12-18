// Against the production build, where the cross-site form check is on (BUG14): Slack's form posts
// reach their route, which then checks their signature, and every other cross-site form is refused.
import { expect, test } from '@playwright/test';

const form = { 'content-type': 'application/x-www-form-urlencoded' };

test('Slack’s unsigned form post reaches the route, and is refused there', async ({ request }) => {
	const res = await request.post('/api/slack/interact', { headers: form, data: 'payload=%7B%7D' });
	expect(res.status()).toBe(401);
	expect(await res.text()).toBe('Not from Slack');
});

test('a form post from another site is refused before any route', async ({ request }) => {
	for (const origin of ['https://evil.test', undefined]) {
		const res = await request.post('/about', {
			headers: { ...form, ...(origin ? { origin } : {}) },
			data: 'x=1'
		});
		expect(res.status()).toBe(403);
		expect(await res.text()).toBe('Cross-site POST form submissions are forbidden');
	}
});
