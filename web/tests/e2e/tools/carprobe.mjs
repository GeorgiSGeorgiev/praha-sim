// Traffic behaviour probe: samples the traffic sim every tick near a place and counts physically
// impossible or rule-breaking moves. argv: out json, place name (street kind 3), seconds, hour, [x,z]
import { chromium } from '@playwright/test';
import { writeFileSync } from 'node:fs';
const [out, place = 'Jiráskovo náměstí', secs = '60', hour = '8', xz, speedBtn = '1×'] =
  process.argv.slice(2);
const browser = await chromium.launch({
  channel: 'msedge',
  args: ['--enable-gpu', '--ignore-gpu-blocklist'],
});
const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
page.on('pageerror', (e) => console.log('pageerror', e.message));
await page.goto(`http://localhost:4173/?t=${hour.padStart(2, '0')}:00&season=summer&weather=clear`);
await page.waitForFunction(() => document.documentElement.dataset.ready === '1', null, { timeout: 180_000 });
const at = await page.evaluate(
  async ([place, xz]) => {
    const a = window.__praha;
    let m = xz ? { x: +xz.split(',')[0], z: +xz.split(',')[1] } : await a.find(place, 3);
    if (!m) m = await a.find(place);
    a.look(m.x, m.z, 220, 30, 50);
    return m;
  },
  [place, xz],
);
console.log('at', JSON.stringify(at));
await page.getByRole('button', { name: speedBtn, exact: true }).click();
await page.waitForTimeout(25000);
const frames = await page.evaluate(
  async (n) => {
    const a = window.__praha;
    const res = [];
    let last = -1;
    while (res.length < n) {
      const t = a.sim().tick;
      if (t !== last) {
        last = t;
        const [q, b] = await Promise.all([a.simQuery('traffic'), a.simQuery('bodies')]);
        const peds = a.agents([20, 21, 22, 23, 24, 25, 26, 27, 28], 400);
        const tr = a.agents([10, 11, 12, 41, 42, 43, 47, 48, 49], 200);
        res.push({ t, q, peds, tr, b });
      }
      await new Promise((r) => setTimeout(r, 15));
    }
    return res;
  },
  Number(secs) * 10,
);
writeFileSync(out, JSON.stringify({ at, frames }));
console.log(
  'frames',
  frames.length,
  'stats',
  JSON.stringify(await page.evaluate(() => window.__praha.sim().stats.systems.traffic)),
  JSON.stringify(await page.evaluate(() => window.__praha.sim().stats.systems.transit)),
  'incidents',
  JSON.stringify(await page.evaluate(() => window.__praha.simQuery('incidents'))).slice(0, 1500),
);
await browser.close();
