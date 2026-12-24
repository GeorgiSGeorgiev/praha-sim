// Dev helper: a drawer of the shell opened by its key, over the app. Usage (in web/, BASE as look.mjs):
//   node tests/e2e/tools/drawer.mjs out.png <key> ["?query"]      (VP=phone: a Pixel 7)
import { chromium, devices } from '@playwright/test';

const [out, key, query = '?pause=1&weather=clear&t=11:00&season=summer'] = process.argv.slice(2);
const base = process.env.BASE ?? 'http://localhost:4173/';
const browser = await chromium.launch({
  channel: process.platform === 'win32' ? 'msedge' : undefined,
  args: ['--enable-gpu', '--ignore-gpu-blocklist'],
});
const ctx = await browser.newContext(
  process.env.VP === 'phone' ? { ...devices['Pixel 7'] } : { viewport: { width: 1200, height: 760 } },
);
const page = await ctx.newPage();
page.on('pageerror', (e) => console.error('pageerror', e.message));
await page.goto(new URL(query, base).href);
await page.waitForFunction(() => document.documentElement.dataset.ready === '1', null, { timeout: 180_000 });
await page.waitForTimeout(2500);
await page.keyboard.press(key);
await page.waitForTimeout(800);
await page.screenshot({ path: out });
await browser.close();
