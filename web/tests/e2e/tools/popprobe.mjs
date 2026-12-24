// Pop-ins on a phone view: argv place, seconds, hour, dist, pitch
import { chromium } from '@playwright/test';
const [place = 'Palackého náměstí', secs = '60', hour = '8', dist = '160', pitch = '35', speed = '1×'] =
  process.argv.slice(2);
const browser = await chromium.launch({
  channel: 'msedge',
  args: ['--enable-gpu', '--ignore-gpu-blocklist'],
});
const page = await (
  await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 1 })
).newPage();
page.on('pageerror', (e) => console.log('pageerror', e.message));
await page.goto(`http://localhost:4173/?t=${hour.padStart(2, '0')}:00&season=summer&weather=clear`);
await page.waitForFunction(() => document.documentElement.dataset.ready === '1', null, { timeout: 180_000 });
const at = await page.evaluate(
  async ([place, d, p]) => {
    const a = window.__praha;
    let m = await a.find(place, 3);
    if (!m) m = await a.find(place);
    a.look(m.x, m.z, +d, +p, 50);
    return m;
  },
  [place, dist, pitch],
);
await page
  .getByRole('button', { name: speed, exact: true })
  .click()
  .catch(() => {});
await page.waitForTimeout(20000);
await page.evaluate(() => {
  window.__praha.pops('on');
  window.__praha.pops('reset');
});
await page.waitForTimeout(2000);
await page.evaluate(() => window.__praha.pops('reset'));
const all = [];
for (let k = 0; k < Number(secs) / 5; k++) {
  await page.waitForTimeout(5000);
  const r = await page.evaluate(async () => {
    const a = window.__praha;
    const r = a.pops();
    a.pops('reset');
    const q = await a.simQuery('traffic');
    const bySlot = new Map(q.map((x) => [x[21], x]));
    r.events = r.events.map((e) => {
      const x = bySlot.get(e.slot);
      return {
        ...e,
        row:
          x && e.agentKind < 10
            ? {
                link: x[5],
                s: x[7],
                v: x[8],
                wait: x[9],
                prev: x[10],
                next: x[11],
                fl: x[14],
                why: x[16],
                at: [Math.round(x[1]), Math.round(x[2])],
              }
            : null,
      };
    });
    return r;
  });
  all.push(r);
}
const sum = (f) => all.reduce((a, r) => a + r[f], 0);
const ev = all
  .flatMap((r) => r.events)
  .map((e) => ({
    k: e.kind,
    ak: e.agentKind,
    x: Math.round(e.x),
    z: Math.round(e.z),
    d: Math.round(e.d),
    sx: +e.sx.toFixed(2),
    sy: +e.sy.toFixed(2),
    slot: e.slot,
    fl: e.flags,
    tick: e.tick,
    row: e.row,
  }));
const byK = {};
const byP = {};
for (const e of ev) {
  const g = e.ak < 10 ? 'car' : e.ak < 20 ? 'transit' : e.ak < 30 ? 'ped' : 'k' + e.ak;
  byK[g] = (byK[g] ?? 0) + 1;
  if (g !== 'ped') {
    const key = g + '@' + Math.round(e.x / 20) * 20 + ',' + Math.round(e.z / 20) * 20;
    byP[key] = (byP[key] ?? 0) + 1;
  }
}
console.log(JSON.stringify({ byK, byP }));
console.log(
  JSON.stringify({
    at: [Math.round(at.x), Math.round(at.z)],
    popIn: sum('popIn'),
    popOut: sum('popOut'),
    frames: sum('frames'),
    inView: all.at(-1).inView,
    ev: ev.filter((e) => e.ak < 20).slice(0, 15),
  }),
);
await browser.close();
