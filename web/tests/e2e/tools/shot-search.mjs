// Dev helper: screenshot after searching a place and opening it in the info panel.
// Usage (in web/, with `npm run preview` or `npm run dev` running):
//   node tests/e2e/tools/shot-search.mjs out.png "<search text>" ["?query"] [lang]
// BASE defaults to http://localhost:4173 (preview). GPU=1 uses the real GPU; otherwise SwiftShader.
import '../../tools/slot-hold.mjs';
import { chromium } from '@playwright/test';

const [out, text, query = '?pause=1&weather=clear&t=11:00&season=summer', lang = 'en'] =
  process.argv.slice(2);
if (!out || !text) {
  console.error('usage: node tests/e2e/tools/shot-search.mjs out.png "search text" ["?query"] [lang]');
  process.exit(1);
}
const base = process.env.BASE ?? 'http://localhost:4173/';
const args = process.env.GPU
  ? ['--enable-gpu', '--ignore-gpu-blocklist']
  : ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'];
const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, args });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
page.on('pageerror', (e) => console.error('pageerror', e.message));
await page.addInitScript((l) => localStorage.setItem('lang', l), lang);
await page.goto(new URL(query, base).href);
await page.waitForFunction(() => document.documentElement.dataset.ready === '1', null, { timeout: 180_000 });
await page.keyboard.press('/');
await page.keyboard.type(text);
await page.getByRole('option').first().waitFor();
await page.keyboard.press('Enter');
await page.getByRole('dialog').waitFor();
await page.waitForTimeout(2500);
await page.waitForFunction(() => document.documentElement.dataset.ready === '1', null, { timeout: 180_000 });
await page.waitForTimeout(800);
await page.screenshot({ path: out });
console.log(`saved ${out}`);
await browser.close();
