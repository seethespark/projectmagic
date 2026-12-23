// What is typed before a page is ready stays typed (BUG29): the scripts are held back, as a slow
// connection does, and then let through.
import { expect, test, type Locator, type Page } from '@playwright/test';

test.skip(!process.env.CI, 'needs the database and GitHub stand-in that CI makes');

async function keeps(page: Page, path: string, box: () => Locator, text: string) {
	const held = Promise.withResolvers<void>();
	await page.route('**/*.js', async (route) => {
		await held.promise;
		await route.continue();
	});
	await page.goto(path, { waitUntil: 'commit' });
	await box().fill(text);
	held.resolve();
	await page.waitForLoadState('networkidle');
	await expect(box()).toHaveValue(text);
}

/** GitHub's sign-in page stood in for, as journeys.e2e.ts does. */
async function signIn(page: Page, login: string) {
	await page.route(/\/auth\/github(\?|$)/, async (route) => {
		const res = await route.fetch({ maxRedirects: 0 });
		const github = new URL(res.headers().location);
		const state = github.searchParams.get('state')!;
		const back = `${github.searchParams.get('redirect_uri')}?${new URLSearchParams({ code: login, state })}`;
		await route.fulfill({ response: res, headers: { ...res.headers(), location: back } });
	});
	await page.goto('/signin');
	await page.getByRole('link', { name: 'Sign in with GitHub' }).click();
	await page.waitForURL(
		(u) => !u.pathname.startsWith('/signin') && !u.pathname.startsWith('/auth')
	);
}

test('the sign-in page’s email box', async ({ page }) => {
	await keeps(
		page,
		'/signin',
		() => page.getByRole('textbox', { name: 'Email address' }),
		'a@b.co'
	);
});

for (const [name, path] of [
	['the home page’s email box', '/'],
	['the welcome page’s email box', '/welcome'],
	['the settings page’s email box', '/settings'],
	['the question box', '/ask']
])
	test(name, async ({ page }) => {
		await signIn(page, 'ada-demo');
		await page.goto(path);
		const box = () =>
			path === '/ask'
				? page.getByRole('searchbox', { name: 'Question' })
				: page.locator('main input[type="email"]').first();
		const there = await box().count();
		test.skip(!there, `no such box for this person at ${path}`);
		await keeps(page, path, box, path === '/ask' ? 'what waits' : 'a@b.co');
	});
