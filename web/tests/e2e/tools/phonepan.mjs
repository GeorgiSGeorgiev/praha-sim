// Pop-ins while panning a phone-sized view over people, cars and trams: like the e2e pan test
// (tests/e2e/sim.spec.ts) but 412×915, close (160 m) and slower (3 m per tick, a finger drag), at 1×.
// Counts pop-ins and pop-outs per agent group with the app's counter (render/agents/pop-counter.ts).
// node tests/e2e/tools/phonepan.mjs [place="Staroměstské náměstí"] [hour=13] [dist=160] [rounds=1] [settle s=8]
import { chromium } from '@playwright/test';

const [place = 'Staroměstské náměstí', hour = '13', dist = '160', rounds = '1', settle = '8'] =
  process.argv.slice(2);
const browser = await chromium.launch({
  channel: 'msedge',
  headless: false,
  args: ['--enable-gpu', '--ignore-gpu-blocklist'],
});
const page = await (await browser.newContext({ viewport: { width: 412, height: 915 } })).newPage();
page.on('pageerror', (e) => console.log('pageerror', e.message));
await page.goto(`http://localhost:4173/?t=${hour.padStart(2, '0')}:00&speed=1`);
await page.waitForFunction(() => window.__praha?.ready?.(), null, { timeout: 180_000 });
await page.evaluate(
  async ([place, d]) => {
    const a = window.__praha;
    const m = (await a.find(place, 4)) ?? (await a.find(place)) ?? { x: 0, z: 0 };
    a.look(m.x, m.z, +d, 0, 40);
  },
  [place, dist],
);
await page.waitForFunction(() => window.__praha.idle(), null, { timeout: 120_000 });
await page.waitForTimeout(+settle * 1000);
console.log('tick at start', await page.evaluate(() => window.__praha.sim().tick));
// the counter's first frame after 'on' has no previous frame: everything on screen would count as in
await page.evaluate(() => window.__praha.pops('on'));
await page.waitForTimeout(2000);
await page.evaluate(() => window.__praha.pops('reset'));
const step = async (dx, dz, f) =>
  page.evaluate(
    async ([dx, dz, f]) => {
      const a = window.__praha;
      const t0 = a.sim().tick;
      while (a.sim().tick === t0) await new Promise((r) => requestAnimationFrame(r));
      if (f !== 1) a.zoomBy(f);
      else {
        const t = a.target();
        a.moveTarget(t.x + dx, t.z + dz);
      }
    },
    [dx, dz, f],
  );
const events = [];
for (let r = 0; r < +rounds; r++) {
  for (let k = 0; k < 40; k++) await step(3, 0, 1);
  for (let k = 0; k < 40; k++) await step(0, 3, 1);
  for (let k = 0; k < 15; k++) await step(0, 0, 1.04);
  for (let k = 0; k < 15; k++) await step(0, 0, 1 / 1.04);
  for (let k = 0; k < 40; k++) await step(-3, -3, 1);
  const p = await page.evaluate(() => {
    const p = window.__praha.pops();
    window.__praha.pops('reset');
    return p;
  });
  events.push(...p.events);
  console.log(
    JSON.stringify({ round: r, popIn: p.popIn, popOut: p.popOut, frames: p.frames, inView: p.inView }),
  );
}
const by = {};
for (const e of events) {
  const g =
    e.agentKind < 10 ? 'car' : e.agentKind < 20 ? 'transit' : e.agentKind < 30 ? 'ped' : `k${e.agentKind}`;
  const key = `${g}:${e.kind}`;
  by[key] = (by[key] ?? 0) + 1;
}
console.log(JSON.stringify({ by, sample: events.slice(0, 8) }));
await browser.close();
