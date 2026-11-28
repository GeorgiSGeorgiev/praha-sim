// Dev helper: capture a screenshot of the running preview server for a quick visual check.
// Usage (in web/): npm run preview -- --port 4173 &  then  node tests/e2e/screenshot.mjs [outfile]
import { chromium } from '@playwright/test';

const out = process.argv[2] ?? 'test-results/screenshot.png';
const browser = await chromium.launch({
  channel: process.platform === 'win32' ? 'msedge' : undefined,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await page.goto('http://localhost:4173/');
await page.waitForTimeout(1500);
await page.screenshot({ path: out });
await browser.close();
console.log(`saved ${out}`);
