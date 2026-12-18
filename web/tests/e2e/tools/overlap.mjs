// Overlap probe: a car's front corners inside a bus, tram, train or lorry body, sampled every tick.
// Env: X, Z, R, SEC, H; VIEW=1 only cars in the view, REAR=1 only same-direction rear ones, TOP=n,
// TRACE=1 the deepest one tick by tick.
import { chromium } from '@playwright/test';
const X = Number(process.env.X ?? -800),
  Z = Number(process.env.Z ?? -400),
  R = Number(process.env.R ?? 300);
const SEC = Number(process.env.SEC ?? 60);
const browser = await chromium.launch({
  channel: 'msedge',
  args: ['--enable-gpu', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: 960, height: 640 } });
await page.goto('http://localhost:4173/');
await page.waitForFunction(() => document.documentElement.dataset.ready === '1', null, { timeout: 180_000 });
await page.evaluate(
  ([x, z, h]) => {
    const a = window.__praha;
    a.setTimeOfDay(h);
    a.look(x, z, 260, 30, 55);
  },
  [X, Z, Number(process.env.H ?? 17)],
);
await page.waitForTimeout(25000);
const frames = await page.evaluate(async (SEC) => {
  const out = [];
  let last = -1;
  const t0 = performance.now();
  while (performance.now() - t0 < SEC * 1000) {
    const t = window.__praha.sim().tick;
    if (t !== last) {
      last = t;
      const [b, q] = await Promise.all([
        window.__praha.simQuery('bodies'),
        window.__praha.simQuery('traffic'),
      ]);
      out.push([t, b, q]);
    }
    await new Promise((r) => setTimeout(r, 20));
  }
  return out;
}, SEC);
const win = await page.evaluate(() => window.__praha.simQuery('window'));
const poly = win.view;
const inView = (x, z) => {
  if (Math.hypot(x - win.cam[0], z - win.cam[1]) > win.draw) return false;
  let ins = false;
  for (let a = 0, b = poly.length / 2 - 1; a < poly.length / 2; b = a++) {
    const xa = poly[2 * a],
      za = poly[2 * a + 1],
      xb = poly[2 * b],
      zb = poly[2 * b + 1];
    if (za > z !== zb > z && x < ((xb - xa) * (z - za)) / (zb - za) + xa) ins = !ins;
  }
  return ins;
};
const CAR = new Set([1, 2, 3]);
const BIG = (k) =>
  k === 4 || k === 10 || k === 11 || k === 12 || (k >= 41 && k <= 49) || (k >= 70 && k <= 79) || k === 14;
const ev = new Map();
let pairs = 0;
for (const [t, b, q] of frames) {
  const why = new Map(q.map((r) => [r[21], r]));
  const cars = b.filter(
    (r) => CAR.has(r[1]) && Math.hypot(r[2] - X, r[3] - Z) < R && (!process.env.VIEW || inView(r[2], r[3])),
  );
  const big = b.filter((r) => BIG(r[1]));
  for (const c of cars) {
    const ch = c[4],
      cx = Math.cos(ch),
      cz = Math.sin(ch);
    // the car's front corners and front middle
    const pts = [-1, 0, 1].map((s) => [c[2] + cx * c[7] - cz * c[8] * s, c[3] + cz * c[7] + cx * c[8] * s]);
    for (const g of big) {
      if (g[6] !== c[6] || Math.hypot(g[2] - c[2], g[3] - c[3]) > g[7] + c[7] + 3) continue;
      pairs++;
      const gx = Math.cos(g[4]),
        gz = Math.sin(g[4]);
      let depth = 0;
      for (const [px, pz] of pts) {
        const dx = px - g[2],
          dz = pz - g[3];
        const al = dx * gx + dz * gz,
          ac = -dx * gz + dz * gx;
        if (Math.abs(al) < g[7] && Math.abs(ac) < g[8])
          depth = Math.max(depth, Math.min(g[7] - Math.abs(al), g[8] - Math.abs(ac)));
      }
      let rel0 = Math.abs(ch - g[4]) % (2 * Math.PI);
      if (rel0 > Math.PI) rel0 = 2 * Math.PI - rel0;
      const rear0 = (c[2] - g[2]) * gx + (c[3] - g[3]) * gz < 0;
      if (process.env.REAR && !(rear0 && rel0 < 1.2)) continue;
      if (depth > 0.15) {
        const key = c[0] + ':' + g[0];
        const r = why.get(c[0]);
        let rel = Math.abs(ch - g[4]) % (2 * Math.PI);
        if (rel > Math.PI) rel = 2 * Math.PI - rel;
        // where on the big body: its rear (dot of the car's offset with its heading < 0)
        const rear = (c[2] - g[2]) * gx + (c[3] - g[3]) * gz < 0;
        const e = ev.get(key) ?? { ticks: 0, max: 0, first: t, car: c, big: g, row: r, rel, rear };
        e.ticks++;
        if (depth > e.max) {
          e.max = depth;
          e.car = c;
          e.big = g;
          e.row = r;
          e.rel = rel;
          e.rear = rear;
        }
        ev.set(key, e);
      }
    }
  }
}
const WHY = [
  'free',
  'leader',
  'signal',
  'yield',
  'right',
  'junction',
  'box',
  'merge',
  'person',
  'transit',
  'car',
  'crosser',
  'ahead',
  'park',
  'next',
  'hold',
];
const list = [...ev.values()].sort((a, b) => b.max - a.max);
console.log(
  'frames',
  frames.length,
  'car-big pairs checked',
  pairs,
  'overlaps',
  list.length,
  'overlap ticks',
  list.reduce((s, e) => s + e.ticks, 0),
);
for (const e of list.slice(0, Number(process.env.TOP ?? 15))) {
  const r = e.row;
  console.log(
    `depth ${e.max.toFixed(2)} ticks ${e.ticks} car k${e.car[1]} @${Math.round(e.car[2])},${Math.round(e.car[3])} into k${e.big[1]} ${e.rear ? 'rear' : 'front'} rel${e.rel.toFixed(2)}`,
    r
      ? `L${r[5]} s${Math.round(r[7])}/${Math.round(r[17])} v${r[8]} prev${r[10]} next${r[11]} lane${r[12]} ${WHY[r[16]]} obs${r[18]}@${r[19]}`
      : '',
  );
}
if (process.env.TRACE && list.length) {
  const e = list[0];
  const cs = e.car[0],
    bs = e.big[0];
  for (const [t, b, q] of frames) {
    if (t < e.first - 15 || t > e.first + 15) continue;
    const c = b.find((r) => r[0] === cs),
      g = b.find((r) => r[0] === bs),
      r = q.find((r) => r[21] === cs);
    if (!c || !g) continue;
    const gap = (g[2] - c[2]) * Math.cos(c[4]) + (g[3] - c[3]) * Math.sin(c[4]) - g[7] - c[7];
    const lat = -(g[2] - c[2]) * Math.sin(c[4]) + (g[3] - c[3]) * Math.cos(c[4]);
    console.log(
      t,
      'car',
      c[2].toFixed(2),
      c[3].toFixed(2),
      c[4].toFixed(2),
      'bus',
      g[2].toFixed(2),
      g[3].toFixed(2),
      g[4].toFixed(2),
      'gap',
      gap.toFixed(2),
      'lat',
      lat.toFixed(2),
      r ? `L${r[5]} s${r[7]} v${r[8]} lane${r[12]} ${WHY[r[16]]} obs${r[18]}@${r[19]} by${r[22]}` : '',
    );
  }
}
await browser.close();
