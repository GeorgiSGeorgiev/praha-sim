// Drawn ground heights from the running app (window.__praha.ground), sampled along lines of points:
// the terrain as the renderer draws it (cut cells beside walls included), for finding a mound, a dip
// or a raised tunnel opening without guessing from screenshots.
// Usage (in web/, with `npm run dev` or `npm run preview` on BASE, default http://localhost:4173):
//   node tests/e2e/tools/ground.mjs x,z,x2,z2,n [...]
// Each argument prints n heights (m Bpv) from (x, z) to (x2, z2); n = 1 prints the height at (x, z).
// Several arguments with the same x range make a small height map (one row per argument).
import { chromium } from '@playwright/test';

const lines = process.argv.slice(2);
if (!lines.length) {
  console.error('usage: node tests/e2e/tools/ground.mjs x,z,x2,z2,n [...]');
  process.exit(1);
}
const base = process.env.BASE ?? 'http://localhost:4173/';
const args =
  process.env.GPU === '0'
    ? ['--enable-unsafe-swiftshader', '--use-angle=swiftshader']
    : ['--enable-gpu', '--ignore-gpu-blocklist'];
const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, args });
const page = await (await browser.newContext({ viewport: { width: 640, height: 480 } })).newPage();
await page.goto(new URL('?pause=1&weather=clear', base).href);
await page.waitForFunction(() => document.documentElement.dataset.ready === '1', null, { timeout: 180_000 });
for (const a of lines) {
  const p = a.split(',').map(Number);
  // look at the first point so its tiles (LOD 0) are loaded
  await page.evaluate((q) => window.__praha.look(q[0], q[1], 60, 0, -40), p);
  await page.waitForTimeout(800);
  await page.waitForFunction(() => window.__praha.idle(), null, { timeout: 120_000 }).catch(() => {});
  const h = await page.evaluate(([x, z, x2, z2, n]) => {
    const out = [];
    for (let k = 0; k < n; k++) {
      const t = n > 1 ? k / (n - 1) : 0;
      out.push(window.__praha.ground(x + (x2 - x) * t, z + (z2 - z) * t).toFixed(1));
    }
    return out;
  }, p);
  console.log(`${a}: ${h.join(' ')}`);
}
await browser.close();
