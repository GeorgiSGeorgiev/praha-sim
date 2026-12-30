// Dev helper: look at any scene points (the camera of window.__praha.look) and write one shot each
// plus a contact sheet. For ad-hoc checks; fixed trouble spots belong in tests/visual/hotspots.json.
// Usage (in web/, with `npm run preview` on BASE, default http://localhost:4173):
//   node tests/e2e/tools/look.mjs <outdir> '[["name", x, z, dist, heading, pitch], …]' ["?query"]
// Scene x = east, z = −north (metres from Old Town Square). VP=phone uses a Pixel 7 viewport.
// RUN='…' runs that code in the page before the shots (e.g. to call the helicopter).
// CAMS=1 also writes each shot's ?cam= value (cams-….json), to link to the same view.
// GPU=0 uses SwiftShader (like CI, slow); the default is the real GPU.
import '../../tools/slot-hold.mjs';
import { chromium, devices } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { contactSheet } from './sheet.mjs';

const [out, json, query = '?pause=1&weather=clear&t=11:00&season=summer'] = process.argv.slice(2);
if (!out || !json) {
  console.error(`usage: node tests/e2e/tools/look.mjs outdir '[["name",x,z,d,h,p],…]' ["?query"]`);
  process.exit(1);
}
mkdirSync(out, { recursive: true });
const base = process.env.BASE ?? 'http://localhost:4173/';
const args =
  process.env.GPU === '0'
    ? ['--enable-unsafe-swiftshader', '--use-angle=swiftshader']
    : ['--enable-gpu', '--ignore-gpu-blocklist'];
const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, args });
const ctx = await browser.newContext(
  process.env.VP === 'phone' ? { ...devices['Pixel 7'] } : { viewport: { width: 960, height: 640 } },
);
const page = await ctx.newPage();
page.on('pageerror', (e) => console.error('pageerror', e.message));
page.on('console', (m) => {
  if (m.type() === 'error') console.error('console', m.text().slice(0, 300));
});
if (process.env.BLOCK) await page.route(process.env.BLOCK, (r) => r.abort());
await page.goto(new URL(query, base).href);
await page.waitForFunction(() => document.documentElement.dataset.ready === '1', null, { timeout: 180_000 });
await page.addStyleTag({ content: '.panel, footer, .toast-slot { display: none !important; }' });
const shots = [];
const cams = {};
if (process.env.RUN) await page.evaluate((c) => void window.eval(c), process.env.RUN);
for (const [name, x, z, d, h, p] of JSON.parse(json)) {
  // (distance 0: at eye height on the ground there, looking along the heading)
  if (d) await page.evaluate((a) => window.__praha.look(...a), [x, z, d, h, p]);
  else await page.evaluate((a) => window.__praha.eye(...a), [x, z, 1.7, h, p]);
  await page.waitForTimeout(600);
  await page.waitForFunction(() => window.__praha.idle(), null, { timeout: 120_000 }).catch(() => {});
  await page
    .waitForFunction(
      () => window.__praha.zooStats?.().idle !== false && window.__praha.gardensReady?.() !== false,
      null,
      { timeout: 60_000 },
    )
    .catch(() => {});
  await page.waitForTimeout(1500);
  const file = `${out}/${name}.png`;
  await page.screenshot({ path: file });
  if (process.env.CAMS) {
    const c = await page.evaluate(() => window.__praha.state());
    cams[name] = [c.x, c.y, c.z, c.heading, c.pitch].map((v) => Math.round(v * 10) / 10).join(',');
  }
  shots.push(file);
}
if (process.env.CAMS)
  writeFileSync(`${out}/cams-${shots.length}-${Date.now()}.json`, JSON.stringify(cams, null, 1));
await contactSheet(browser, shots, `${out}/_sheet.png`);
console.log(`${shots.length} shots and _sheet.png in ${out}`);
await browser.close();
