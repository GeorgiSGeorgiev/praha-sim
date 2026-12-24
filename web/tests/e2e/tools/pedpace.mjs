// People pacing while waiting: per tick rows of waiting people (wait > 0) near a point; counts back-and-forth
// moves (direction reversals of > 0.3 m steps) per person. argv: x z speed secs
import { chromium } from '@playwright/test';
const [xs, zs, speedBtn = 'Real time', secs = '40', hour = '08'] = process.argv.slice(2);
const X = Number(xs),
  Z = Number(zs);
const browser = await chromium.launch({
  channel: 'msedge',
  args: ['--enable-gpu', '--ignore-gpu-blocklist'],
});
const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
await page.goto(`http://localhost:4173/?t=${hour}:15&season=summer&weather=clear`);
await page.waitForFunction(() => document.documentElement.dataset.ready === '1', null, { timeout: 180_000 });
await page.evaluate(([x, z]) => window.__praha.look(x, z, 150, 20, 55), [X, Z]);
await page.getByRole('button', { name: speedBtn, exact: true }).click();
await page.waitForTimeout(15000);
const frames = await page.evaluate(
  async ([n, X, Z]) => {
    const a = window.__praha;
    const res = [];
    let last = -1;
    while (res.length < n) {
      const t = a.sim().tick;
      if (t !== last) {
        last = t;
        const q = await a.simQuery('peds');
        res.push({ t, rows: q.rows.filter((r) => Math.hypot(r[1] - X, r[2] - Z) < 200) });
      }
      await new Promise((r) => setTimeout(r, 15));
    }
    return res;
  },
  [Number(secs) * 10, X, Z],
);
const tr = new Map();
for (const f of frames)
  for (const r of f.rows) {
    if (!tr.has(r[0])) tr.set(r[0], []);
    tr.get(r[0]).push([f.t, r[1], r[2], r[9], r[6], r[3], r[4]]);
  }
let pacers = 0,
  waiting = 0;
const ex = [];
for (const [slot, p] of tr) {
  let rev = 0,
    lastDx = 0,
    lastDz = 0,
    waited = false;
  for (let i = 1; i < p.length; i++) {
    if (p[i][3] <= 0 || p[i - 1][3] <= 0) {
      lastDx = lastDz = 0;
      continue;
    }
    waited = true;
    const dx = p[i][1] - p[i - 1][1],
      dz = p[i][2] - p[i - 1][2];
    if (Math.hypot(dx, dz) < 0.3) continue;
    if (lastDx * dx + lastDz * dz < 0) rev++;
    lastDx = dx;
    lastDz = dz;
  }
  if (waited) waiting++;
  if (rev >= 2) {
    pacers++;
    if (ex.length < 5)
      ex.push({
        slot,
        rev,
        track: p
          .filter((q) => q[3] > 0)
          .slice(0, 40)
          .map((q) => [q[0], q[1], q[2], q[3], q[4]]),
      });
  }
}
console.log('people', tr.size, 'waited', waiting, 'pacing (>=2 reversals while waiting)', pacers);
for (const e of ex) console.log(JSON.stringify(e).slice(0, 900));
await browser.close();
