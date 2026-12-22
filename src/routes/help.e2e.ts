import { expect, test } from '@playwright/test';

test('anyone can read the help, from the home page to a section', async ({ page }) => {
	await page.goto('/');
	await page.getByRole('link', { name: 'Help', exact: true }).first().click();
	await page.getByRole('link', { name: 'Use Project Magic in Slack' }).click();
	await expect(page.locator('h1')).toHaveText('Use Project Magic in Slack');
	await page
		.getByRole('navigation', { name: 'On this page' })
		.getByRole('link', { name: 'Raise an item from Slack' })
		.click();
	await expect(page).toHaveURL(/#raise-an-item-from-slack$/);
	expect((await page.goto('/help/nope'))!.status()).toBe(404);
	await expect(page.getByRole('link', { name: 'Get help' })).toHaveAttribute(
		'href',
		/\/help\/when-something-goes-wrong#/
	);
});
