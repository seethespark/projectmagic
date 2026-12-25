// The main journeys (PM100), against the production build and a database filled by `make seed`, with
// GitHub and Postmark stood in for (test/e2e/stand-in.mjs). In order, as each goes on from the last:
// one database serves the run, and the stand-in's repositories last as long as the server.
import { expect, test, type Page } from '@playwright/test';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import postgres from 'postgres';
import en from '../../messages/en-GB.json' with { type: 'json' };

// Each has several steps that commit, merge and sync, so the usual 30 seconds isn't enough on a busy machine.
test.describe.configure({ mode: 'serial', timeout: 90_000 });
test.skip(!process.env.CI, 'changes the database it runs on: set CI=1 on one made for it');

/** GitHub's own two pages, signing in as `login` and installing the App. The app's redirect to each is
 * caught before the browser follows it, and turned into the one GitHub would send back. */
async function atGithub(page: Page, login: string, installation?: number) {
	await page.route(/\/auth\/github(\?|$)|\/tenant\/installations\/connect$/, async (route) => {
		const res = await route.fetch({ maxRedirects: 0 });
		const github = new URL(res.headers().location);
		expect(github.origin).toBe('https://github.com');
		const state = github.searchParams.get('state')!;
		const back = github.pathname.startsWith('/login/oauth/authorize')
			? `${github.searchParams.get('redirect_uri')}?${new URLSearchParams({ code: login, state })}`
			: `/tenant/installations/setup?${new URLSearchParams({ installation_id: String(installation), setup_action: 'install', state })}`;
		await route.fulfill({ response: res, headers: { ...res.headers(), location: back } });
	});
}
async function signIn(page: Page, login: string, installation?: number) {
	await atGithub(page, login, installation);
	await page.goto('/signin');
	await page.getByRole('link', { name: 'Sign in with GitHub' }).click();
	await page.waitForURL(
		(u) => !u.pathname.startsWith('/signin') && !u.pathname.startsWith('/auth')
	);
}

test('a platform admin signs in with GitHub and opens sign-up', async ({ page }) => {
	await signIn(page, 'ada-demo');
	await expect(page.getByRole('link', { name: 'orchard' }).first()).toBeVisible();
	await page.goto('/admin/settings');
	await page.getByRole('radio', { name: /^open/ }).check();
	await page.getByRole('button', { name: 'Save', exact: true }).first().click();
	await expect(page.getByRole('status')).toHaveText('Saved.');
});

test('someone new makes a team, connects GitHub and sees their project', async ({ page }) => {
	await signIn(page, 'fay-e2e', 910000);
	await expect(page.getByRole('heading', { name: 'Welcome to Project Magic' })).toBeVisible();
	await page.getByLabel('Name').fill('Fay’s Pottery');
	await page.getByRole('button', { name: 'Create team' }).click();
	await page.waitForURL((u) => u.pathname !== '/welcome');

	await page.goto('/tenant/installations');
	await page.getByRole('button', { name: 'Install on a GitHub account' }).click();
	await expect(page.getByText('Connected fay-e2e.')).toBeVisible();
	await expect(page.getByText('1 repository is ready.')).toBeVisible({ timeout: 20_000 });

	await page.goto('/p/kiln');
	await expect(page.getByText('Glaze recipes')).toBeVisible();
});

test('they add an item, edit it, and accept what is built', async ({ page }) => {
	await signIn(page, 'fay-e2e');
	await page.goto('/p/kiln/new');
	await page.getByRole('textbox', { name: 'Title' }).fill('Firing log');
	await page.getByRole('button', { name: 'Add', exact: true }).click();
	await page.waitForURL(/\/p\/kiln(\/i\/|\?|$)/, { timeout: 20_000 });
	await page.goto('/p/kiln');
	// Held until a quiet minute has passed, or they save (PM25).
	await expect(page.getByText('Firing log', { exact: true })).toBeVisible();
	await expect(page.getByText('1 unsaved edit')).toBeVisible();

	await page.goto('/p/kiln/i/KI2/edit');
	await page.getByRole('textbox', { name: 'Title' }).fill('Firing log, with photographs');
	await page.getByRole('button', { name: /^Save/ }).last().click();
	await page.waitForURL(/\/p\/kiln\/i\/KI2(\?|$)/, { timeout: 20_000 });

	await page.goto('/p/kiln/i/KI1');
	await page.getByRole('button', { name: 'Accept', exact: true }).click();
	await expect(page.getByText('3 unsaved edits')).toBeVisible();
	await page.getByRole('button', { name: 'Save now' }).click();
	await expect(page.getByText('unsaved edit')).toHaveCount(0, { timeout: 20_000 });

	// Read again from the repository, where they are now.
	await page.goto('/p/kiln?done=1');
	await expect(page.getByText('Firing log, with photographs')).toBeVisible();
	await page.goto('/p/kiln/i/KI1');
	await expect(page.getByText(/Accepted .* by/).first()).toBeVisible();
	await expect(page.getByRole('button', { name: 'Accept', exact: true })).toHaveCount(0);
});

test('someone with no GitHub account signs in by email and comments', async ({ page }) => {
	const file = process.env.E2E_MAIL!;
	rmSync(file, { force: true }); // an earlier run's
	await page.goto('/signin');
	await page.getByLabel('Email address').fill('dee@example.com');
	await page.getByRole('button', { name: 'Email me a link' }).click();
	await expect(page.getByRole('status')).toContainText('dee@example.com');
	const link = () =>
		existsSync(file)
			? (JSON.parse(readFileSync(file, 'utf8')) as { to: string; text: string }[])
					.findLast((m) => m.to === 'dee@example.com')
					?.text.match(/http:\/\/localhost:4173\/signin\/email\/\S+/)?.[0]
			: undefined;
	await expect.poll(link, { timeout: 20_000 }).toBeTruthy();
	await page.goto(link()!);
	await page.getByRole('button', { name: 'Sign in' }).click();
	await page.waitForURL('/');

	await page.goto('/p/orchard/i/NW9');
	await page.getByLabel('Comment for the agents').fill('Please add a header row.');
	await page.getByRole('button', { name: 'Comment', exact: true }).click();
	await expect(page.locator('.prose').getByText('Please add a header row.')).toBeVisible({
		timeout: 20_000
	});
	// A comment on a built item sends it back.
	await expect(page.getByText('Dee Client').first()).toBeVisible();
	expect((await page.goto('/tenant/members'))!.status()).toBe(403);
});

test('the platform admin sees the new team’s counts, and not its projects', async ({ page }) => {
	await signIn(page, 'ada-demo');
	await page.goto('/admin/tenants');
	await page.getByRole('link', { name: 'Fay’s Pottery' }).click();
	await expect(page.getByRole('heading', { name: /Fay’s Pottery/ })).toContainText('active');
	await expect(page.locator('.stats')).toContainText('1projects');
	await expect(page.getByText('Glaze recipes')).toHaveCount(0);
	expect((await page.goto('/p/kiln'))!.status()).toBe(404);
});

test('the platform admin changes a service setting, and no secret comes back', async ({ page }) => {
	await signIn(page, 'ada-demo');
	// Typed before the page is live, a value is cleared as Svelte takes the form over.
	await page.goto('/admin/settings', { waitUntil: 'networkidle' });
	const form = (name: string) => page.locator(`form:has(input[value="${name}"])`);
	await form('email.from').locator('input[name="value"]').fill('Demo <demo@example.com>');
	await form('email.from').getByRole('button', { name: 'Save' }).click();
	await expect(form('email.from').getByRole('status')).toContainText('saved');
	await expect(form('email.from').locator('input[name="value"]')).toHaveValue(
		'Demo <demo@example.com>'
	);
	await expect(form('github.client_secret').locator('input[name="value"]')).toHaveValue('');
	await expect(form('github.client_secret')).toContainText('Set.');
	await expect(form('github.client_secret').getByRole('button', { name: 'Clear' })).toHaveCount(0);
});

test('the platform admin sees what was sent, and not to whom', async ({ page }) => {
	await signIn(page, 'ada-demo');
	await page.goto('/admin/support');
	// The sign-in link someone asked for above.
	const row = page.locator('tbody tr', { hasText: 'Sign-in link' }).first();
	await expect(row).toContainText('d…@example.com');
	await expect(row).toContainText('Sent');
	await expect(page.locator('table')).not.toContainText('dee@example.com');
});

test('the platform admin makes an agent, which reads counts and no names', async ({ page }) => {
	await signIn(page, 'ada-demo');
	await page.goto('/admin/agents', { waitUntil: 'networkidle' });
	await page.getByLabel('Name').fill('weekly-triage');
	await page.getByRole('button', { name: 'Add agent' }).click();
	const token = await page.getByRole('status').locator('code').innerText();
	const get = (path: string, bearer = token) =>
		page.request.get(`/insights/v1/${path}`, { headers: { authorization: `Bearer ${bearer}` } });
	expect((await get('events', 'pmi_wrong')).status()).toBe(401);
	const events = await get('events');
	expect(events.status()).toBe(200);
	const said = await events.text();
	expect(said).toContain('sign_in.completed');
	expect(said).not.toContain('ada-demo');
	expect((await get('deploys')).status()).toBe(200);
});

test('a team with a Backlog.md folder adds a task, finishes one on the Board and removes one', async ({
	page
}) => {
	// Task folders are off until a platform admin turns the flag on.
	const sql = postgres(process.env.DATABASE_URL!);
	await sql`update feature_flag set enabled = true where key = 'backlog_md'`;
	await sql.end();

	await signIn(page, 'gus-e2e', 920000);
	await page.getByLabel('Name').fill('Gus’s Allotment');
	await page.getByRole('button', { name: 'Create team' }).click();
	await page.waitForURL((u) => u.pathname !== '/welcome');
	await page.goto('/tenant/installations');
	await page.getByRole('button', { name: 'Install on a GitHub account' }).click();
	await expect(page.getByText('1 repository is ready.')).toBeVisible({ timeout: 20_000 });

	await page.goto('/p/tray/new', { waitUntil: 'networkidle' });
	await page.getByRole('textbox', { name: 'Title' }).fill('Net the brassicas');
	await page.getByRole('textbox', { name: 'Description' }).fill('Before the pigeons do.');
	await page.getByRole('button', { name: 'Add', exact: true }).click();
	await page.waitForURL(/\/p\/tray\/i\/TASK-2/, { timeout: 20_000 });
	await expect(page.getByRole('heading', { name: /Net the brassicas/ })).toBeVisible();

	await page.goto('/p/tray/i/TASK-2/edit', { waitUntil: 'networkidle' });
	await page.getByRole('textbox', { name: 'Title' }).fill('Net all the brassicas');
	await page.getByRole('button', { name: 'Save', exact: true }).click();
	await page.waitForURL(/\/p\/tray\/i\/TASK-2(\?|$)/, { timeout: 20_000 });
	await expect(page.getByRole('heading', { name: /Net all the brassicas/ })).toBeVisible();

	// A drop on Done asks about the unchecked criterion first.
	await page.goto('/p/tray/board', { waitUntil: 'networkidle' });
	const done = page.locator('.cell[data-status="done"]');
	// The events a drag sends, as the mouse's own don't start one in every headless browser. A column
	// takes a drop only if it cancels `dragover`, and Done here holds no card to drop beside.
	const held = await page.evaluateHandle(() => new DataTransfer());
	await page.locator('[data-id="TASK-1"]').dispatchEvent('dragstart', { dataTransfer: held });
	const taken = await done.evaluate(
		(cell, dataTransfer) =>
			!cell.dispatchEvent(
				new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer })
			),
		held
	);
	expect(taken).toBe(true);
	await done.dispatchEvent('drop', { dataTransfer: held });
	await page.getByRole('button', { name: en.ui_task_finish, exact: true }).click();
	await expect(done.locator('[data-id="TASK-1"]')).toBeVisible({ timeout: 20_000 });

	// Removing an open task moves its file to the archive, which isn't read.
	await page.goto('/p/tray/i/TASK-2/edit', { waitUntil: 'networkidle' });
	await page.getByRole('button', { name: 'Remove TASK-2' }).click();
	await page.getByRole('checkbox', { name: en.project_mean_it }).check();
	await page.getByRole('button', { name: 'Remove TASK-2' }).click();
	await page.waitForURL(/\/p\/tray(\?|$)/, { timeout: 20_000 });
	await expect(page.getByText('Net all the brassicas')).toHaveCount(0);
});
