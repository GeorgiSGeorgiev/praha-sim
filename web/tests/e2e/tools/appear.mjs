// New road vehicles appearing near the camera target (phone view): first-seen flags (2 source/faded,
// 128 parked), distance, position; and vehicles vanishing. argv: place secs speed hour
import { chromium } from '@playwright/test';
const [place = 'Karlovo náměstí', secs = '60', speed = '1×', hour = '8', R = '170'] = process.argv.slice(2);
const browser = await chromium.launch({
  channel: 'msedge',
  args: ['--enable-gpu', '--ignore-gpu-blocklist'],
});
const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
await page.goto(`http://localhost:4173/?t=${hour.padStart(2, '0')}:00&season=summer&weather=clear`);
await page.waitForFunction(() => document.documentElement.dataset.ready === '1', null, { timeout: 180_000 });
const at = await page.evaluate(async (place) => {
  const a = window.__praha;
  let m = await a.find(place, 3);
  if (!m) m = await a.find(place);
  a.look(m.x, m.z, 160, 35, 50);
  return m;
}, place);
await page.getByRole('button', { name: speed, exact: true }).click();
await page.waitForTimeout(20000);
const res = await page.evaluate(
  async ([n, X, Z, R]) => {
    const a = window.__praha;
    const seen = new Map();
    const news = [];
    const gone = [];
    const jumps = [];
    let first = true;
    for (let k = 0; k < n; k++) {
      const rows = a.agents([1, 2, 3, 4, 10, 11], 3000);
      const now = new Map();
      for (const r of rows) now.set(r[4], r);
      for (const [id, r] of now) {
        const o = seen.get(id);
        if (o) {
          const j = Math.hypot(r[1] - o[1], r[2] - o[2]);
          if (j > 12 && Math.hypot(r[1] - X, r[2] - Z) < R)
            jumps.push({
              id,
              kind: r[0],
              fl: r[6],
              j: Math.round(j),
              from: [Math.round(o[1]), Math.round(o[2])],
              to: [Math.round(r[1]), Math.round(r[2])],
              t: k,
            });
          continue;
        }
        const d = Math.hypot(r[1] - X, r[2] - Z);
        if (!first && d < R)
          news.push({
            id,
            kind: r[0],
            fl: r[6],
            x: Math.round(r[1]),
            z: Math.round(r[2]),
            d: Math.round(d),
            t: k,
          });
      }
      for (const [id, r] of seen)
        if (!now.has(id) && Math.hypot(r[1] - X, r[2] - Z) < R)
          gone.push({ id, kind: r[0], fl: r[6], x: Math.round(r[1]), z: Math.round(r[2]), t: k });
      seen.clear();
      for (const [id, r] of now) seen.set(id, r);
      first = false;
      await new Promise((r) => setTimeout(r, 200));
    }
    return { news, gone, jumps };
  },
  [Number(secs) * 5, at.x, at.z, Number(R)],
);
const g = (l) => {
  const o = {};
  for (const e of l) {
    const k = 'fl' + e.fl;
    o[k] = (o[k] ?? 0) + 1;
  }
  return o;
};
console.log(JSON.stringify(await page.evaluate(() => window.__praha.sim().stats.systems.transit)));
console.log(
  place,
  'new',
  res.news.length,
  JSON.stringify(g(res.news)),
  'gone',
  res.gone.length,
  JSON.stringify(g(res.gone)),
);
console.log('new', JSON.stringify(res.news.slice(0, 30)));
console.log('gone', JSON.stringify(res.gone.slice(0, 15)));
console.log('jumps', res.jumps.length, JSON.stringify(res.jumps.slice(0, 20)));
await browser.close();
