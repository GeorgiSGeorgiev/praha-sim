// Every tunnel opening's floor as the renderer draws it (window.__praha.ground): the ground just in
// front of each headwall, across the opening, must lie at the track's level (portals.json y). A
// terrain cell left sloping at the opening's corner (a step line ending there, or two walls in one
// cell) shows as ground rising across the opening: the Vyšehrad and main-station mouths
// (user 2026-12-08). The pipeline's own ground model does not reproduce those cells, so this reads
// the running app.
// Usage (in web/, with `npm run dev` or `npm run preview` on BASE, default http://localhost:4173):
//   node tests/e2e/tools/portal-floors.mjs [maxOff=0.5]
// Prints every portal off by more than maxOff metres (worst point, scene x, z) and a summary line;
// exits 1 if any is.
import { chromium } from '@playwright/test';

const maxOff = Number(process.argv[2] ?? 0.5);
const base = process.env.BASE ?? 'http://localhost:4173/';
const args =
  process.env.GPU === '0'
    ? ['--enable-unsafe-swiftshader', '--use-angle=swiftshader']
    : ['--enable-gpu', '--ignore-gpu-blocklist'];
const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, args });
const page = await (await browser.newContext({ viewport: { width: 640, height: 480 } })).newPage();
await page.goto(new URL('?pause=1&weather=clear', base).href);
await page.waitForFunction(() => document.documentElement.dataset.ready === '1', null, { timeout: 180_000 });
const pf = await page.evaluate(() =>
  fetch('data/portals.json').then((r) => (r.ok ? r.json() : { portals: [] })),
);
const AHEAD = [0.5, 1.5, 3]; // metres in front of the mouth
const ACROSS = 9; // samples across 85 % of the opening
let bad = 0;
let n = 0;
for (const [i, p] of pf.portals.entries()) {
  if (p.y === null || p.y === undefined) continue;
  n++;
  await page.evaluate((q) => window.__praha.look(q.x, q.z, 60, 0, -40), p);
  await page.waitForTimeout(800);
  await page.waitForFunction(() => window.__praha.idle(), null, { timeout: 120_000 }).catch(() => {});
  const worst = await page.evaluate(
    ([q, ahead, across]) => {
      let w = { off: 0, x: q.x, z: q.z };
      for (const a of ahead)
        for (let k = 0; k < across; k++) {
          const s = (-0.85 + (1.7 * k) / (across - 1)) * q.half;
          const x = q.x - q.dx * a - q.dz * s;
          const z = q.z - q.dz * a + q.dx * s;
          const off = window.__praha.ground(x, z) - q.y;
          if (Math.abs(off) > Math.abs(w.off)) w = { off, x, z };
        }
      return w;
    },
    [p, AHEAD, ACROSS],
  );
  if (Math.abs(worst.off) > maxOff) {
    bad++;
    console.log(
      `portal ${String(i).padStart(2, '0')} kind ${p.kind} at ${p.x.toFixed(0)},${p.z.toFixed(0)}: ` +
        `floor ${worst.off > 0 ? '+' : ''}${worst.off.toFixed(2)} m at ${worst.x.toFixed(1)},${worst.z.toFixed(1)}`,
    );
  }
}
console.log(`${bad} of ${n} openings have their floor more than ${maxOff} m off the track level`);
await browser.close();
process.exit(bad ? 1 : 0);
