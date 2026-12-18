// Against the production build (BUG15): every page says what it may load and run, and the public
// pages run and draw under it, with nothing refused.
import { expect, test } from '@playwright/test';

for (const path of ['/', '/demo', '/signin', '/about', '/privacy']) {
	test(`${path} runs under its Content-Security-Policy`, async ({ page }) => {
		const refused: string[] = [];
		page.on('console', (m) => {
			if (/Content Security Policy|Content-Security-Policy/i.test(m.text())) refused.push(m.text());
		});
		const res = await page.goto(path);
		const csp = res!.headers()['content-security-policy'];
		expect(csp).toMatch(/script-src 'self' 'unsafe-hashes' 'sha256-[^']+' 'nonce-/);
		expect(csp).toContain("frame-ancestors 'none'");
		// SvelteKit's inline start script ran under its nonce: it sets this global.
		await page.waitForFunction(() => Object.keys(window).some((k) => k.startsWith('__sveltekit_')));
		expect(refused).toEqual([]);
	});
}

test('an inline handler that gets into a page does not run', async ({ page }) => {
	await page.goto('/about');
	const ran = await page.evaluate(
		() =>
			new Promise<boolean>((done) => {
				const w = window as unknown as { handled?: boolean };
				w.handled = false;
				const img = document.createElement('img');
				img.setAttribute('onerror', 'window.handled = true');
				img.src = 'data:,not-an-image';
				document.body.append(img);
				setTimeout(() => done(w.handled === true), 300);
			})
	);
	expect(ran).toBe(false);
});

test('script that gets into a page some other way does not run', async ({ page }) => {
	await page.goto('/about');
	const ran = await page.evaluate(
		() =>
			new Promise<boolean>((done) => {
				(window as unknown as { injected?: boolean }).injected = false;
				const s = document.createElement('script');
				s.textContent = 'window.injected = true';
				document.head.append(s);
				setTimeout(() => done((window as unknown as { injected: boolean }).injected), 200);
			})
	);
	expect(ran).toBe(false);
});
