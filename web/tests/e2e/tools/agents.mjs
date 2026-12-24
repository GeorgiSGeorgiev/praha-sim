// Dev helper: close-ups of live agents. Looks at an area, lets the simulation fill it, then frames
// the agents of the given kinds nearest the view centre, one shot each, plus a contact sheet.
// Usage (in web/, with `npm run preview` on BASE, default http://localhost:4173):
//   node tests/e2e/tools/agents.mjs <outdir> <x> <z> "<kinds, e.g. 1,12,41,20>" [count] [dist] ["?query"]
// Kinds: sim/kinds.ts (1 car, 10 bus, 12 tram, 41/42 tram cab sections, 20–28 people).
// SPAWN="70,71,…" spawns one vehicle of each kind near the point first.
// VP=phone uses a Pixel 7 viewport; GPU=0 uses SwiftShader (slow). CROP=3 keeps the middle third
// (the camera stays ≥ 30 m away, so people are small).
import { chromium, devices } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { contactSheet } from './sheet.mjs';

const [
  out,
  xs,
  zs,
  kindsArg,
  countArg = '6',
  distArg = '25',
  query = '?t=11:00&season=summer&weather=clear',
] = process.argv.slice(2);
if (!out || !kindsArg) {
  console.error('usage: node tests/e2e/tools/agents.mjs outdir x z "1,12,20" [count] [dist] ["?query"]');
  process.exit(1);
}
mkdirSync(out, { recursive: true });
const kinds = kindsArg.split(',').map(Number);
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
await page.goto(new URL(query, base).href);
await page.waitForFunction(() => document.documentElement.dataset.ready === '1', null, { timeout: 180_000 });
await page.addStyleTag({ content: '.panel, footer, .toast-slot { display: none !important; }' });
await page.evaluate(([x, z]) => window.__praha.look(x, z, 220, 200, 40), [Number(xs), Number(zs)]);
// SPAWN="70,71": one vehicle of each kind on the roads around the point (models the mix lacks)
// at the same road point, 7 s apart (each drives off first), then the clock pauses for the shots
const spawn = (process.env.SPAWN ?? '').split(',').filter(Boolean);
await page.waitForTimeout(8000); // the window fills
const spawned = () => page.evaluate(() => window.__praha.sim().stats?.systems?.traffic?.spawnedByEditor ?? 0);
for (const k of spawn) {
  // the road point may be taken by a car: retry until the spawn counter moves
  for (let tries = 0; tries < 12; tries++) {
    const before = await spawned();
    await page.evaluate(([k, x, z]) => window.__praha.spawn(k, x, z), [Number(k), Number(xs), Number(zs)]);
    await page.waitForTimeout(1000);
    if ((await spawned()) > before) break;
  }
  await page.waitForTimeout(6000); // it starts from rest: room for the next
}
if (spawn.length) await page.evaluate(() => window.__praha.setSpeed(0));
const found = await page.evaluate(([k, n]) => window.__praha.agents(k, n), [kinds, Number(countArg) * 3]);
const shots = [];
const used = [];
for (const [k, x, z, h] of found) {
  if (shots.length >= Number(countArg)) break;
  if (used.some(([ux, uz]) => Math.hypot(ux - x, uz - z) < 15)) continue;
  used.push([x, z]);
  // look from behind-left of the agent, along its heading
  const heading = ((90 - (h * 180) / Math.PI + 360 + 150) % 360) | 0;
  await page.evaluate((a) => window.__praha.look(...a), [x, z, Number(distArg), heading, 28]);
  await page.waitForTimeout(500);
  await page.waitForFunction(() => window.__praha.idle(), null, { timeout: 60_000 }).catch(() => {});
  await page.waitForTimeout(1200);
  const file = `${out}/k${k}-${shots.length}.png`;
  const crop = Number(process.env.CROP ?? 1);
  const vp = page.viewportSize();
  const cw = vp.width / crop;
  const ch = vp.height / crop;
  await page.screenshot({
    path: file,
    clip: crop > 1 ? { x: (vp.width - cw) / 2, y: (vp.height - ch) / 2, width: cw, height: ch } : undefined,
  });
  shots.push(file);
}
if (shots.length) await contactSheet(browser, shots, `${out}/_sheet.png`);
console.log(`${found.length} agents found, ${shots.length} shots in ${out}`);
await browser.close();
