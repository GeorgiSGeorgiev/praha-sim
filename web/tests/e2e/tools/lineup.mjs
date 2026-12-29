// Dev helper: all zoo species on one picture (tests/visual/zoo/lineup.html), bundled into a build that is previewed.
// Usage (in web/): BASE=http://127.0.0.1:4173/ node tests/e2e/tools/lineup.mjs <dist> out.png "?pose=walk&ids=…" [out2.png "?…"]
import { chromium } from '@playwright/test';
import { join } from 'node:path';
import { build } from 'vite';

const [dist, ...args] = process.argv.slice(2);
await build({ configFile: false, root: 'tests/visual/zoo', base: './', publicDir: false, logLevel: 'error', build: { target: 'esnext', outDir: join(dist, 'lineup'), emptyOutDir: true, rollupOptions: { input: 'tests/visual/zoo/lineup.html' } } }); // prettier-ignore
const base = process.env.BASE ?? 'http://localhost:4173/';
const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, args: ['--enable-gpu', '--ignore-gpu-blocklist'] }); // prettier-ignore
for (let i = 0; i < args.length; i += 2) {
  const page = await browser.newPage({ viewport: { width: 1980, height: 1900 } });
  page.on('pageerror', (e) => console.error('pageerror', e.message));
  page.on('console', (m) => ['error', 'info'].includes(m.type()) && console.log(m.text().slice(0, 1500)));
  await page.goto(`${base}lineup/lineup.html${args[i + 1] ?? ''}`);
  await page.waitForFunction(() => document.documentElement.dataset.ready === '1', null, { timeout: 30_000 }).catch((e) => console.error(e.message)); // prettier-ignore
  await page.locator('canvas').screenshot({ path: args[i] });
  await page.close();
}
await browser.close();
