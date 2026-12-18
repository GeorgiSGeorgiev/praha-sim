// Gridlock probe: vehicles waiting long near a point, the head of each "held by" chain, trams held
// over a minute, and (once 12 trams are held) the full car/tram/person chains. Env: X, Z, R (m), MIN
// (minutes), H (hour, default 17), FIND (a place name to print), SHOT (png path at the walk).
import { chromium } from '@playwright/test';
const base = 'http://localhost:4173/';
const X = Number(process.env.X ?? -900),
  Z = Number(process.env.Z ?? -400),
  R = Number(process.env.R ?? 200);
const MIN = Number(process.env.MIN ?? 4);
const browser = await chromium.launch({
  channel: 'msedge',
  args: ['--enable-gpu', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: 960, height: 640 } });
await page.goto(new URL(`?t=${process.env.T ?? '17:00'}`, base).href);
await page.waitForFunction(() => document.documentElement.dataset.ready === '1', null, { timeout: 180_000 });
if (process.env.FIND)
  console.log('find', JSON.stringify(await page.evaluate((n) => window.__praha.find(n), process.env.FIND)));
await page.evaluate(
  ([x, z, h]) => {
    const a = window.__praha;
    a.setTimeOfDay(h);
    a.look(x, z, 220, 30, 55);
  },
  [X, Z, Number(process.env.H ?? 17)],
);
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
async function walk() {
  const tq = await page.evaluate(() => window.__praha.simQuery('transit'));
  const all = await page.evaluate(() => window.__praha.simQuery('traffic'));
  const car = new Map(all.map((r) => [r[21], r]));
  const tram = new Map();
  tq.trips.forEach((r, k) => {
    for (const sl of [r[6], ...r.slice(11)]) if (sl >= 0) tram.set(sl, [r, tq.drawn[k], tq.state[k]]);
  });
  const peds = new Map(
    ((await page.evaluate(() => window.__praha.simQuery('peds')))?.rows ?? []).map((r) => [r[0], r]),
  );
  const starts = all
    .filter((r) => Math.hypot(r[1] - X, r[2] - Z) < R)
    .sort((a, b) => b[9] - a[9])
    .slice(0, 1);
  const tstarts = tq.trips
    .map((r, k) => [r, tq.drawn[k], tq.state[k]])
    .filter(([, d]) => d && Math.hypot(d[1] - X, d[2] - Z) < R)
    .sort((a, b) => b[2][0] - a[2][0])
    .slice(0, 3)
    .map(([r]) => r[6]);
  for (const st of [...starts.map((r) => r[21]), ...tstarts]) {
    console.log('=== chain');
    let slot = st;
    const seen = new Set();
    for (let k = 0; k < 60 && slot >= 0; k++) {
      if (seen.has(slot)) {
        console.log('  CYCLE at', slot);
        break;
      }
      seen.add(slot);
      const c = car.get(slot);
      if (c) {
        console.log(
          `  car ${slot} ${WHY[c[16]]} k${c[4]} L${c[5]} s${Math.round(c[7])}/${Math.round(c[17])} v${c[8]} wait${Math.round(c[9])} @${Math.round(c[1])},${Math.round(c[2])} next${c[11]} -> ${c[22]}`,
        );
        slot = c[22];
        continue;
      }
      const t = tram.get(slot);
      if (t) {
        const [r, d, s2] = t;
        console.log(
          `  tram ${slot} trip${r[0]} @${Math.round(d?.[1])},${Math.round(d?.[2])} heldS${Math.round(r[7])} st${s2.map((v) => Math.round(v))} -> ${r[8]}`,
        );
        slot = r[8];
        if (slot === -2) console.log('  (red light)');
        continue;
      }
      const p = peds.get(slot);
      console.log(
        '  other slot',
        slot,
        p ? `ped @${p[1]},${p[2]} walk${p[3]} still${p[4]} pose${p[5]} nudgeAge${p[6]} waitT${p[9]}` : '',
      );
      break;
    }
  }
}

let walked = false;
const t0 = Date.now();
const heads = {};
const series = [];
while (Date.now() - t0 < MIN * 60000) {
  await page.waitForTimeout(10000);
  const rows = (await page.evaluate(() => window.__praha.simQuery('traffic'))).filter(
    (r) => Math.hypot(r[1] - X, r[2] - Z) < R,
  );
  const bySlot = new Map(rows.map((r) => [r[21], r]));
  const long = rows.filter((r) => r[9] > 60);
  const tq0 = await page.evaluate(() => window.__praha.simQuery('transit'));
  const tramsHeld = tq0.trips.filter(
    (r, k) =>
      tq0.drawn[k] && Math.hypot(tq0.drawn[k][1] - X, tq0.drawn[k][2] - Z) < R && tq0.state[k][0] > 600,
  ).length;
  const st = await page.evaluate(() => {
    const sy = window.__praha.sim().stats?.systems ?? {};
    const t = sy.traffic ?? {};
    return [t.deadlocks, t.stuck, t.stuckVisible, sy.peds?.blockers, sy.peds?.live];
  });
  series.push([
    Math.round((Date.now() - t0) / 1000),
    rows.length,
    rows.filter((r) => r[8] < 0.3).length,
    long.length,
    tramsHeld,
    ...st,
  ]);
  if (!walked && tramsHeld >= 12) {
    walked = true;
    console.log('walk at', series.at(-1)[0]);
    await walk();
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  }
  for (const r of long) {
    let h = r,
      seen = new Set([r[21]]),
      cyc = false;
    for (let k = 0; k < 30; k++) {
      const nx = bySlot.get(h[22]);
      if (!nx) break;
      if (seen.has(nx[21])) {
        cyc = true;
        break;
      }
      seen.add(nx[21]);
      h = nx;
    }
    const key = `${WHY[h[16]] ?? h[16]}${cyc ? '(cycle)' : ''} kind${h[4]} L${h[5]} s${Math.round(h[7])}/${Math.round(h[17])} @${Math.round(h[1])},${Math.round(h[2])} next${h[11]} obs${h[18]}`;
    heads[key] = (heads[key] ?? 0) + 1;
  }
}
// walk from the longest waiter: its chain head; for a box head, the rearmost vehicle on its next link, and so on
{
  const all = await page.evaluate(() => window.__praha.simQuery('traffic'));
  const bySlot = new Map(all.map((r) => [r[21], r]));
  const byLink = new Map();
  for (const r of all) {
    if (!byLink.has(r[5])) byLink.set(r[5], []);
    byLink.get(r[5]).push(r);
  }
  const near = all.filter((r) => Math.hypot(r[1] - X, r[2] - Z) < R).sort((a, b) => b[9] - a[9]);
  const fmt = (h) =>
    `${WHY[h[16]] ?? h[16]} k${h[4]} L${h[5]} lane${h[12]} s${Math.round(h[7])}/${Math.round(h[17])} v${h[8]} wait${Math.round(h[9])} @${Math.round(h[1])},${Math.round(h[2])} next${h[11]} obs${h[18]}@${h[19]} by${h[22]}`;
  for (const start of near.slice(0, 2)) {
    console.log('--- walk from', fmt(start));
    let h = start;
    const seen = new Set();
    for (let k = 0; k < 25; k++) {
      if (seen.has(h[21])) {
        console.log('CYCLE');
        break;
      }
      seen.add(h[21]);
      let nx = bySlot.get(h[22]);
      if (!nx && h[16] === 6) {
        const q = (byLink.get(h[11]) ?? []).sort((a, b) => a[7] - b[7]);
        nx = q[0];
        if (!nx) {
          console.log(
            '  next link empty',
            h[11],
            JSON.stringify(await page.evaluate((l) => window.__praha.simQuery(`link:${l}`), h[11])),
          );
          break;
        }
      }
      if (!nx) break;
      h = nx;
      console.log('  ', fmt(h));
    }
  }
}
{
  const tq = await page.evaluate(() => window.__praha.simQuery('transit'));
  const trips = tq.trips
    .map((r, k) => [
      ...r.slice(0, 3),
      tq.drawn[k]?.[1] ?? r[3],
      tq.drawn[k]?.[2] ?? r[4],
      ...r.slice(5),
      'st',
      ...tq.state[k],
    ])
    .filter((r) => Math.hypot(r[3] - X, r[4] - Z) < R);
  console.log(
    'trams near',
    trips
      .map(
        (r) =>
          `${Math.round(r[3])},${Math.round(r[4])} held${Math.round(r[7])} by${r[8]}/${r[9]} st${r.slice(r.indexOf('st') + 1).map((v) => Math.round(v * 10) / 10)}`,
      )
      .join(' | '),
  );
  const all = await page.evaluate(() => window.__praha.simQuery('traffic'));
  const bySlot = new Map(all.map((r) => [r[21], r]));
  console.log('transit near:', trips.length, 'held > 15 s:');
  for (const r of trips.filter((r) => r[7] > 15).slice(0, 12)) {
    const b = bySlot.get(r[8]);
    console.log(
      '  trip',
      r[0],
      '@',
      Math.round(r[3]),
      Math.round(r[4]),
      'held',
      Math.round(r[7]),
      's by',
      r[8],
      'kind',
      r[9],
      b
        ? `(car ${WHY[b[16]]} L${b[5]} s${Math.round(b[7])}/${Math.round(b[17])} v${b[8]} wait${Math.round(b[9])} by${b[22]})`
        : '',
    );
  }
}
console.log(
  't, near, stopped, waiting>60s, trams held>60s, deadlocks, stuck, stuckVisible, ped blockers, peds:',
  JSON.stringify(series),
);
console.log(
  Object.entries(heads)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 15)
    .map(([k, v]) => `${v}\t${k}`)
    .join('\n'),
);
await browser.close();
