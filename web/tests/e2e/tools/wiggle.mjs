// Wiggle probe: per vehicle near a point, sampled every sim tick, the turning that cancels itself out
// in 15 m pieces of path (zigzag rad/km; WORST=n lists the worst pieces) and yaw flips (MODE yaw|side,
// TH, FLIPS; TRACE=1 prints the first one's path). Env: X, Z, R, SEC, H.
import { chromium } from '@playwright/test';
const base = 'http://localhost:4173/';
const X = Number(process.env.X ?? -800),
  Z = Number(process.env.Z ?? -400),
  R = Number(process.env.R ?? 250);
const SEC = Number(process.env.SEC ?? 60);
const browser = await chromium.launch({
  channel: 'msedge',
  args: ['--enable-gpu', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: 960, height: 640 } });
await page.goto(base);
await page.waitForFunction(() => document.documentElement.dataset.ready === '1', null, { timeout: 180_000 });
await page.evaluate(
  ([x, z, h]) => {
    const a = window.__praha;
    a.setTimeOfDay(h);
    a.look(x, z, 220, 30, 55);
  },
  [X, Z, Number(process.env.H ?? 12)],
);
await page.waitForTimeout(30000);
const samples = await page.evaluate(
  async ([X, Z, R, SEC]) => {
    const out = [];
    const t0 = performance.now();
    let lastTick = -1;
    while (performance.now() - t0 < SEC * 1000) {
      const tick = window.__praha.sim().tick;
      if (tick !== lastTick) {
        lastTick = tick;
        const rows = await window.__praha.simQuery('traffic');
        out.push([
          tick,
          rows
            .filter((r) => Math.hypot(r[1] - X, r[2] - Z) < R)
            .map((r) => [r[0], r[1], r[2], r[3], r[5], r[10], r[11], r[12], r[8], r[7], r[17], r[4]]),
        ]);
      }
      await new Promise((r) => setTimeout(r, 30));
    }
    return out;
  },
  [X, Z, R, SEC],
);
// per vehicle series
const by = new Map();
for (const [tick, rows] of samples)
  for (const r of rows) {
    if (!by.has(r[0])) by.set(r[0], []);
    by.get(r[0]).push([tick, ...r.slice(1)]);
  }
const ang = (a) => {
  a %= 2 * Math.PI;
  if (a > Math.PI) a -= 2 * Math.PI;
  if (a < -Math.PI) a += 2 * Math.PI;
  return a;
};
const events = [];
let moving = 0;
for (const [id, s] of by) {
  // yaw rate per metre driven, from consecutive samples
  const yr = [];
  for (let k = 1; k < s.length; k++) {
    const d = Math.hypot(s[k][1] - s[k - 1][1], s[k][2] - s[k - 1][2]);
    if (d < 0.05 || s[k][0] - s[k - 1][0] > 3) {
      yr.push(null);
      continue;
    }
    // MODE=side: sideways motion per metre driven (relative to the vehicle's own heading); else yaw per metre
    const h = s[k - 1][3];
    const side = (-(s[k][1] - s[k - 1][1]) * Math.sin(h) + (s[k][2] - s[k - 1][2]) * Math.cos(h)) / d;
    yr.push([process.env.MODE === 'side' ? side : ang(s[k][3] - s[k - 1][3]) / d, k, d]);
  }
  moving += yr.filter(Boolean).length;
  // a wiggle: |yaw/m| above 0.03 one way, then the other within 12 m driven, then back again
  for (let k = 0; k < yr.length; k++) {
    const a = yr[k];
    const TH = Number(process.env.TH ?? 0.03);
    if (!a || Math.abs(a[0]) < TH) continue;
    let dist = 0,
      flips = 0,
      sign = Math.sign(a[0]);
    for (let j = k + 1; j < yr.length && dist < 15; j++) {
      const b = yr[j];
      if (!b) break;
      dist += b[2];
      if (Math.abs(b[0]) > TH && Math.sign(b[0]) !== sign) {
        flips++;
        sign = -sign;
      }
    }
    if (flips >= Number(process.env.FLIPS ?? 2)) {
      const r = s[a[1]];
      events.push([
        id,
        Math.round(r[1]),
        Math.round(r[2]),
        'L' + r[4],
        'prev' + r[5],
        'next' + r[6],
        'lane' + r[7],
        'v' + r[8],
        's' + Math.round(r[9]) + '/' + Math.round(r[10]),
        'k' + r[11],
      ]);
      k += 10;
    }
  }
}
// zigzag: in 15 m chunks of each path, the turning that cancels out (sum |dh| - |sum dh|), rad per km
let excess = 0,
  km = 0;
const worst = [];
for (const s of by.values()) {
  let acc = 0,
    abs = 0,
    sum = 0,
    x0 = null;
  for (let k = 1; k < s.length; k++) {
    const d = Math.hypot(s[k][1] - s[k - 1][1], s[k][2] - s[k - 1][2]);
    if (s[k][0] - s[k - 1][0] > 3 || d > 5) {
      acc = abs = sum = 0;
      continue;
    }
    const dh = ang(s[k][3] - s[k - 1][3]);
    acc += d;
    abs += Math.abs(dh);
    sum += dh;
    km += d / 1000;
    if (x0 === null) x0 = s[k];
    if (acc >= 15) {
      const ex = abs - Math.abs(sum);
      excess += ex;
      if (ex > 0.15)
        worst.push([
          Math.round(ex * 100) / 100,
          Math.round(x0[1]),
          Math.round(x0[2]),
          'L' + x0[4],
          'next' + x0[6],
          'prev' + x0[5],
        ]);
      acc = abs = sum = 0;
      x0 = null;
    }
  }
}
console.log(
  'zigzag rad/km',
  Math.round((excess / Math.max(km, 1e-9)) * 100) / 100,
  'km',
  Math.round(km * 100) / 100,
  'chunks>0.15:',
  worst.length,
);
for (const w of worst.sort((a, b) => b[0] - a[0]).slice(0, Number(process.env.WORST ?? 0)))
  console.log('  ', w.join(' '));
console.log('vehicles', by.size, 'moving samples', moving, 'wiggles', events.length);
const ids = new Set();
for (const e of events)
  if (!ids.has(e[0]) && ids.size < 25) {
    ids.add(e[0]);
    console.log(e.join(' '));
  }
if (process.env.TRACE && events.length) {
  const [id, ex, ez] = events[0];
  for (const r of by.get(id))
    if (Math.hypot(r[1] - ex, r[2] - ez) < 25)
      console.log(r.map((v) => (typeof v === 'number' ? Math.round(v * 100) / 100 : v)).join(' '));
}
if (process.env.DUMP) {
  const s = by.get(Number(process.env.DUMP));
  for (const r of s ?? [])
    console.log(r.map((v) => (typeof v === 'number' ? Math.round(v * 100) / 100 : v)).join(' '));
}
await browser.close();
