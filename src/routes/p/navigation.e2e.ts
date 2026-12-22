import { expect, test } from '@playwright/test';
import { createHmac } from 'node:crypto';
import { existsSync } from 'node:fs';
import postgres from 'postgres';
import { formatId } from '../../lib/core/ids.ts';

// Signed in against the configured database, so it runs in CI, which seeds one, and where .env is set
// up, and is skipped elsewhere. It guards PM13's bug: moving between projects in the browser kept the first one's page.
const env = existsSync('.env');
test.skip(!env && !process.env.CI, 'needs .env and a synced database');

test('moving from one project to another shows the other project', async ({ page, context }) => {
	if (env) process.loadEnvFile('.env');
	// The longest-standing platform admin, such as `make seed`'s ada-demo.
	const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
	const [admin] = await sql<{ account_id: string }[]>`
		select account_id from account where platform_role = 'admin' and deleted_at is null
		order by created_at limit 1`;
	await sql.end();
	test.skip(!admin, 'needs a platform admin');
	const v = `${formatId('account', admin.account_id)}:${Math.floor(Date.now() / 1000)}`;
	const value = `${v}.${createHmac('sha256', process.env.SESSION_SECRET!).update(v).digest('base64url')}`;
	await context.addCookies([
		{ name: 'pm_session', value, domain: 'localhost', path: '/', httpOnly: true }
	]);

	await page.goto('/');
	const links = page.locator('aside nav[aria-label="Projects"] a');
	test.skip((await links.count()) < 2, 'needs two projects');
	const [first, second] = [links.nth(0), links.nth(1)];
	const names = [(await first.textContent())!.trim(), (await second.textContent())!.trim()];

	await first.click();
	await expect(page.locator('main .head h1')).toHaveText(names[0]);
	await second.click();
	await expect(page.locator('main .head h1')).toHaveText(names[1]);
	await page.locator('nav.tabs a', { hasText: 'Board' }).click();
	await first.click();
	await expect(page.locator('main .head h1')).toHaveText(names[0]);
});
