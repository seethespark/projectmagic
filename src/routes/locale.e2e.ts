// The reader's locale (PM92), against the production build: the page says its language, from the
// catalogue's locales, whatever the browser asks for.
import { expect, test } from '@playwright/test';

test('the page declares en-GB, the only locale so far', async ({ page }) => {
	await page.goto('/about');
	await expect(page.locator('html')).toHaveAttribute('lang', 'en-GB');
});

test('a browser asking for another language still gets en-GB', async ({ browser }) => {
	const context = await browser.newContext({ locale: 'de-DE' });
	const page = await context.newPage();
	await page.goto('/about');
	await expect(page.locator('html')).toHaveAttribute('lang', 'en-GB');
	await context.close();
});
