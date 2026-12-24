// Per sim tick: transit trips near a point: drawn front s, timetable dist, lag, speed; reports jumps
// (drawn s advancing > J m in one tick). argv: place secs speed J
import { chromium } from '@playwright/test';
const [place = 'Jiráskovo náměstí', secs = '40', speed = 'Real time', J = '6'] = process.argv.slice(2);
const browser = await chromium.launch({
  channel: 'msedge',
  args: ['--enable-gpu', '--ignore-gpu-blocklist'],
});
const page = await (await browser.newContext({ viewport: { width: 412, height: 915 } })).newPage();
await page.goto(`http://localhost:4173/?t=08:00&season=summer&weather=clear`);
await page.waitForFunction(() => document.documentElement.dataset.ready === '1', null, { timeout: 180_000 });
const at = await page.evaluate(async (place) => {
  const a = window.__praha;
  let m = await a.find(place, 3);
  if (!m) m = await a.find(place);
  a.look(m.x, m.z, 160, 35, 50);
  return m;
}, place);
await page
  .getByRole('button', { name: speed, exact: true })
  .click()
  .catch(() => {});
await page.waitForTimeout(15000);
const res = await page.evaluate(
  async ([n, X, Z, J]) => {
    const a = window.__praha;
    const prev = new Map();
    const jumps = [];
    let last = -1,
      got = 0,
      missed = 0;
    while (got < n) {
      const t = a.sim().tick;
      if (t !== last) {
        if (last >= 0 && t - last > 1) missed += t - last - 1;
        const q = await a.simQuery('transit');
        const tk = a.sim().tick;
        q.trips.forEach((r, i) => {
          const [h, x, z] = q.drawn[i];
          if (h < 0 || Math.hypot(x - X, z - Z) > 250) return;
          const key = r[0] * 2 + r[1];
          const st = q.state[i];
          const p = prev.get(key);
          if (p && p.tick === tk - 1 && st[2] - p.s > J)
            jumps.push({
              key,
              tick: tk,
              ds: +(st[2] - p.s).toFixed(1),
              dist: +r[2].toFixed(1),
              lag: +r[5].toFixed(1),
              plag: +p.lag.toFixed(1),
              v: +st[3].toFixed(1),
              held: r[7],
              by: r[8],
              pos: [Math.round(x), Math.round(z)],
            });
          prev.set(key, { tick: tk, s: st[2], lag: r[5] });
        });
        last = tk;
        got++;
      }
      await new Promise((r) => setTimeout(r, 10));
    }
    return { jumps, missed, stats: a.sim().stats.systems.transit };
  },
  [Number(secs) * 10, at.x, at.z, Number(J)],
);
console.log('jumps', res.jumps.length, 'missed ticks', res.missed, JSON.stringify(res.stats));
console.log(JSON.stringify(res.jumps.slice(0, 25)));
await browser.close();
