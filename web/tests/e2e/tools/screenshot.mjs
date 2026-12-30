// Dev helper: screenshots of the running app once all tiles are ready.
// Usage (in web/): node tests/e2e/tools/screenshot.mjs <out.png> "<query, e.g. ?cam=x,y,z,heading,pitch&t=14:00&pause=1&weather=clear>" [...more pairs]
// BASE defaults to http://localhost:5173 (npm run dev); set BASE for the preview server.
// GPU=1 uses the real GPU; otherwise SwiftShader (like CI).
import '../../tools/slot-hold.mjs';
import { chromium } from '@playwright/test';

const base = process.env.BASE ?? 'http://localhost:5173/';
const pairs = process.argv.slice(2);
if (pairs.length < 2 || pairs.length % 2) {
  console.error('usage: node tests/e2e/tools/screenshot.mjs out.png "?query" [out2.png "?query2" ...]');
  process.exit(1);
}
const args = process.env.GPU
  ? ['--enable-gpu', '--ignore-gpu-blocklist']
  : ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'];
const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, args });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('pageerror', (e) => console.error('pageerror', e.message));
for (let i = 0; i < pairs.length; i += 2) {
  await page.goto(new URL(pairs[i + 1], base).href);
  await page.waitForFunction(() => document.documentElement.dataset.ready === '1', null, {
    timeout: 120_000,
  });
  await page.waitForTimeout(800);
  await page.screenshot({ path: pairs[i] });
  console.log(`saved ${pairs[i]}`);
}
await browser.close();
