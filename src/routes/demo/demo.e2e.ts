import { expect, test } from '@playwright/test';

test('a stranger can look round the demo without signing in (PM74)', async ({ page }) => {
	await page.goto('/');
	await page.getByRole('link', { name: 'See a demo project' }).click();
	await expect(page).toHaveURL(/\/demo$/);
	await expect(page.getByText('Waiting on you · 3')).toBeVisible();

	await page.getByRole('link', { name: 'Acme website' }).click();
	await expect(page.locator('nav.tabs a[aria-current="page"]')).toContainText('List');
	await page.locator('nav.tabs a', { hasText: 'Plan' }).click();
	await expect(page.getByRole('heading', { name: 'Phase 3: billing' })).toBeVisible();
	await page.locator('nav.tabs a', { hasText: 'Board' }).click();
	await page.locator('.card[data-id="AW12"]').click();
	await expect(page).toHaveURL(/\/demo\/acme\/i\/AW12$/);
	await expect(page.getByRole('heading', { name: 'Invoices as PDF' })).toBeVisible();

	// Editing is off: nothing to send, and the editing addresses don't exist.
	await expect(page.locator('form')).toHaveCount(0);
	expect((await page.request.get('/demo/acme/i/AW12/edit')).status()).toBe(404);

	// A link to GitHub explains itself rather than leaving for a repository that isn't there.
	await page.getByRole('link', { name: 'feat/aw12-invoices' }).click();
	await expect(page.getByText('In a real project this link opens the branch')).toBeVisible();
});
