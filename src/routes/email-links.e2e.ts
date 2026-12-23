// The pages opened from an email, whose address holds a token (PM70), pressed in a real browser. They keep the
// address from other sites with a referrer policy, which also decides the Origin their forms send (BUG25).
import { expect, test } from '@playwright/test';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import postgres from 'postgres';

const env = existsSync('.env');
test.skip(!env && !process.env.CI, 'needs a database filled by make seed');

const token = () => {
	const text = randomBytes(32).toString('base64url');
	return { text, hash: createHash('sha256').update(text).digest('hex') };
};
async function withDb<T>(fn: (sql: postgres.Sql) => Promise<T>): Promise<T> {
	if (env) process.loadEnvFile('.env');
	const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
	try {
		return await fn(sql);
	} finally {
		await sql.end();
	}
}

test('a sign-in link signs in the person it was sent to', async ({ page }) => {
	const t = token();
	// Made two hours ago, so that it doesn't count against the links Dee may ask for in a minute.
	await withDb(
		(sql) => sql`insert into sign_in_link (token_hash, account_id, next, expires_at, created_at)
			select ${t.hash}, account_id, '/', now() + interval '15 minutes', now() - interval '2 hours'
			from account where login_email = 'dee@example.com' and deleted_at is null`
	);
	await page.goto(`/signin/email/${t.text}`);
	await page.getByRole('button', { name: 'Sign in' }).click();
	await expect(page.getByRole('button', { name: /Dee Client/ })).toBeVisible();
});

test('an invitation by email is accepted from its link', async ({ page }) => {
	const t = token();
	const email = `eve-${Date.now()}@example.com`;
	await withDb(
		(sql) => sql`insert into invitation (tenant_id, email, by_email, token_hash, expires_at)
			select tenant_id, ${email}, true, ${t.hash}, now() + interval '1 day'
			from tenant where slug = 'acme-demo' and deleted_at is null`
	);
	await page.goto(`/invite/${t.text}`);
	await page.getByRole('textbox').first().fill('Eve Analyst');
	await page.getByRole('button', { name: /Join/ }).click();
	await expect(page.getByRole('button', { name: /Eve Analyst/ })).toBeVisible();
});

test('a name typed before the page is ready stays typed (BUG28)', async ({ page }) => {
	const t = token();
	await withDb(
		(sql) => sql`insert into invitation (tenant_id, email, by_email, token_hash, expires_at)
			select tenant_id, ${`fay-${Date.now()}@example.com`}, true, ${t.hash}, now() + interval '1 day'
			from tenant where slug = 'acme-demo' and deleted_at is null`
	);
	// Hold the page's scripts back, as a slow connection does.
	const held = Promise.withResolvers<void>();
	await page.route('**/*.js', async (route) => {
		await held.promise;
		await route.continue();
	});
	await page.goto(`/invite/${t.text}`, { waitUntil: 'commit' });
	const name = page.getByRole('textbox').first();
	await name.fill('Fay Early');
	held.resolve();
	await page.waitForLoadState('networkidle');
	await expect(name).toHaveValue('Fay Early');
});

test('their addresses are not passed to another site', async ({ page }) => {
	const sent: string[] = [];
	page.on('request', (r) => {
		if (new URL(r.url()).hostname !== 'localhost') sent.push(r.headers().referer ?? '');
	});
	for (const path of ['/signin/email/secret-token', '/invite/secret-token']) {
		await page.goto(path);
		await expect(page.locator('meta[name="referrer"]')).toHaveAttribute('content', 'same-origin');
	}
	// The fonts, at least, come from elsewhere.
	expect(sent.length).toBeGreaterThan(0);
	expect(sent.join()).not.toContain('secret-token');
});
