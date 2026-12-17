// Takes the home page's screenshots from the demo (PM74, PM75), so they are always the real product.
// Run it after a change to how a project looks: `make screenshots`. Needs Playwright's Chromium.
// Each is taken light and dark, at a desktop's and a phone's width, and kept as WebP.
import { chromium, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'vite';

const OUT = 'src/lib/assets/home';
interface Shot {
	name: string;
	path: string;
	target: string;
	/** Crop below this element. */
	until?: string;
	/** Scroll a wide view sideways to start at this element. */
	from?: string;
	/** Leave these out. */
	hide?: string;
	/** On a phone, where a whole page is too tall or too wide: a part of it. */
	phone?: Partial<Shot>;
}
const SHOTS: Shot[] = [
	{
		name: 'overview',
		path: '/demo',
		target: '.cards .card',
		phone: { hide: '.cards .block ~ .block, .cards .foot' }
	},
	{
		name: 'item',
		path: '/demo/acme/i/AW12',
		target: 'article.item',
		phone: { target: 'article.item .main' }
	},
	// The first lane: the columns, and a card in each that has one.
	{
		name: 'board',
		path: '/demo/acme/board',
		target: '.board',
		until: '.lane',
		phone: { from: '.cell[data-status="in progress"]' }
	}
];
const SIZES = [
	{ suffix: '', width: 1180, height: 900, scale: 2 },
	{ suffix: '-phone', width: 480, height: 800, scale: 2 }
];

/** PNG to WebP in the browser, which saves a dependency. */
async function webp(page: Page, png: Buffer): Promise<Buffer> {
	const url = await page.evaluate(
		async (src) => {
			const img = new Image();
			img.src = src;
			await img.decode();
			const canvas = document.createElement('canvas');
			canvas.width = img.width;
			canvas.height = img.height;
			canvas.getContext('2d')!.drawImage(img, 0, 0);
			return canvas.toDataURL('image/webp', 0.85);
		},
		`data:image/png;base64,${png.toString('base64')}`
	);
	return Buffer.from(url.split(',')[1], 'base64');
}

/** Each picture's size on the page, so the home page leaves room for it before it loads. */
const sizes: Record<string, { width: number; height: number }> = {};

const server = await createServer({ server: { port: 5188, strictPort: true } });
await server.listen();
const browser = await chromium.launch();
try {
	mkdirSync(OUT, { recursive: true });
	for (const size of SIZES)
		for (const scheme of ['light', 'dark'] as const) {
			const page = await browser.newPage({
				viewport: size,
				deviceScaleFactor: size.scale,
				colorScheme: scheme
			});
			for (const s of SHOTS) {
				const shot = size.suffix ? { ...s, ...s.phone } : s;
				await page.goto(`http://localhost:5188${shot.path}`, { waitUntil: 'networkidle' });
				await page.evaluate(() => document.fonts.ready);
				if (shot.hide) await page.addStyleTag({ content: `${shot.hide} { display: none }` });
				if (shot.from)
					await page
						.locator(shot.from)
						.first()
						.evaluate((e) => e.scrollIntoView({ block: 'nearest', inline: 'start' }));
				const box = (await page.locator(shot.target).first().boundingBox())!;
				if (shot.until) {
					const end = (await page.locator(shot.until).first().boundingBox())!;
					box.height = end.y + end.height - box.y;
				}
				const png = await page.screenshot({ clip: box, fullPage: true });
				const file = `${shot.name}${size.suffix}${scheme === 'dark' ? '-dark' : ''}.webp`;
				writeFileSync(`${OUT}/${file}`, await webp(page, png));
				sizes[`${shot.name}${size.suffix}`] = {
					width: Math.round(box.width),
					height: Math.round(box.height)
				};
				// The README's picture.
				if (file === 'overview.webp') writeFileSync('docs/home.png', png);
				console.log(`${file}  ${Math.round(box.width)} × ${Math.round(box.height)}`);
			}
			await page.close();
		}
	writeFileSync(`${OUT}/sizes.json`, JSON.stringify(sizes, null, '\t') + '\n');
} finally {
	await browser.close();
	await server.close();
}
