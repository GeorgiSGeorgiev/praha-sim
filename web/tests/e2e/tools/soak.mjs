// Watchability soak (M6b Part 0): runs the city at busy places and prints, per place, the anomaly
// counters of sim/anomalies.ts (sideways, through parked cars and poles, in floodwater, stuck by cause)
// and the vehicles that appeared or vanished in view. One JSON line per place.
// Env: MIN (real minutes per place, default 2.5 = 10 agent minutes at 4x), SPEED (default 4), H (hour,
// default 17), PLACES (comma-separated names, default six busy places), SCEN ('fire' | 'flood' | ''),
// ROWS=1 prints the last anomaly rows of each place too, BASE (another preview, to compare builds).
import { chromium } from '@playwright/test';
const base = process.env.BASE ?? 'http://localhost:4173/';
const MIN = Number(process.env.MIN ?? 2.5);
const SPEED = Number(process.env.SPEED ?? 4);
const PLACES = (
  process.env.PLACES ??
  'Václavské náměstí,Národní,Karlovo náměstí,Náměstí Republiky,Klárov,Malostranské náměstí'
).split(',');
const browser = await chromium.launch({
  channel: 'msedge',
  args: ['--enable-gpu', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('pageerror', (e) => console.error('pageerror', e.message));
await page.goto(new URL('?pause=1&weather=clear&tier=medium', base).href);
await page.waitForFunction(() => document.documentElement.dataset.ready === '1', null, { timeout: 180_000 });
const stats = () =>
  page.evaluate(() => {
    const s = window.__praha.sim().stats?.systems ?? {};
    return { a: s.anomalies ?? {}, t: s.traffic ?? {} };
  });
for (const name of PLACES) {
  const at = await page.evaluate((n) => window.__praha.find(n), name);
  if (!at) {
    console.log(JSON.stringify({ place: name, error: 'not found' }));
    continue;
  }
  await page.evaluate(
    ([x, z, h]) => {
      const a = window.__praha;
      a.setTimeOfDay(h);
      a.look(x, z, 260, 30, 50);
      a.setSpeed(1);
    },
    [at.x, at.z, Number(process.env.H ?? 17)],
  );
  await page.waitForTimeout(20_000); // traffic fills the new view
  if (process.env.SCEN === 'fire')
    await page.evaluate(([x, z]) => window.__praha.fire({ x, z, repairS: 3600 }), [at.x, at.z]);
  if (process.env.SCEN === 'flood') await page.evaluate(() => window.__praha.flood({ q: 4020 }));
  const s0 = await stats();
  await page.evaluate(() => window.__praha.pops('on'));
  await page.evaluate(() => window.__praha.pops('reset'));
  await page.evaluate((sp) => window.__praha.setSpeed(sp), SPEED);
  let veh = 0;
  let n = 0;
  const end = Date.now() + MIN * 60_000;
  while (Date.now() < end) {
    await page.waitForTimeout(10_000);
    veh += (await stats()).t.vehicles ?? 0;
    n++;
  }
  await page.evaluate(() => window.__praha.setSpeed(0));
  const s1 = await stats();
  const pops = await page.evaluate(() => window.__praha.pops());
  const d = (k, o = 'a') => (s1[o][k] ?? 0) - (s0[o][k] ?? 0);
  const stuckBy = Object.fromEntries(
    Object.entries(s1.a)
      .filter(([k, v]) => k.startsWith('stuck_') && v > 0)
      .map(([k, v]) => [k.slice(6), v]),
  );
  console.log(
    JSON.stringify({
      place: name,
      vehicles: Math.round(veh / Math.max(1, n)),
      sideways: [d('sideways'), d('sidewaysInView')],
      jump: [d('jump'), d('jumpInView')],
      throughParked: [d('throughParked'), d('throughParkedInView')],
      throughPole: [d('throughPole'), d('throughPoleInView')],
      inWater: [d('inWater'), d('inWaterInView')],
      stuck60: s1.a.stuckNow,
      stuck120: s1.a.stuckLong,
      stuckBy,
      goneInView: d('goneInView', 't'),
      sourced: d('sourced', 't'),
      deadlocks: d('deadlocks', 't'),
      popIn: pops.popIn,
      popOut: pops.popOut,
    }),
  );
  if (process.env.ROWS)
    console.log(JSON.stringify(await page.evaluate(() => window.__praha.simQuery('anomalies'))));
  if (process.env.SCEN === 'flood') await page.evaluate(() => window.__praha.flood({ q: 0 }));
}
await browser.close();
