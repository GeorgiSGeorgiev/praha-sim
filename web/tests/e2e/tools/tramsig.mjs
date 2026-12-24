// Tram signals probe: transit stats (railStops, redRuns) at a speed, plus heads near a point and shots.
// argv: outdir, x, z, speed button, seconds
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
const [out, xs, zs, speedBtn = 'Real time', secs = '60'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const X = Number(xs),
  Z = Number(zs);
const browser = await chromium.launch({
  channel: 'msedge',
  args: ['--enable-gpu', '--ignore-gpu-blocklist'],
});
const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
page.on('pageerror', (e) => console.log('pageerror', e.message));
await page.goto('http://localhost:4173/?t=08:15&season=summer&weather=clear');
await page.waitForFunction(() => document.documentElement.dataset.ready === '1', null, { timeout: 180_000 });
await page.evaluate(([x, z]) => window.__praha.look(x, z, 160, 20, 55), [X, Z]);
await page.getByRole('button', { name: speedBtn, exact: true }).click();
await page.waitForTimeout(Number(secs) * 1000);
const st = await page.evaluate(() => window.__praha.sim().stats.systems);
console.log('transit', JSON.stringify(st.transit), 'lights', JSON.stringify(st.lights));
const heads = (await page.evaluate(() => window.__praha.agents([60, 61, 62, 63, 64, 65, 66], 5000))).filter(
  (v) => Math.hypot(v[1] - X, v[2] - Z) < 150,
);
const byKind = {};
for (const h of heads) byKind[h[0]] = (byKind[h[0]] ?? 0) + 1;
console.log('heads near', heads.length, JSON.stringify(byKind));
await page.screenshot({ path: `${out}/overview.png` });
await browser.close();
