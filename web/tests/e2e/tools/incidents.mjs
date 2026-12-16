// Incidents at perf viewpoints at 1×: cars found inside a tram, bus or train (and who moved into whom:
// seeded there, the transit vehicle arrived on it, the car drove in on a tick it sensed or one it
// did not), and incidents logged per minute by type and kinds (1 collision, 2 car–person touch).
// Needs `npm run preview` on 4173.
// node tests/e2e/tools/incidents.mjs [--secs 60] [--only id,id] [--json out.json]
import { chromium } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';

const argv = process.argv.slice(2);
const arg = (k, d) => {
  const i = argv.indexOf(`--${k}`);
  return i >= 0 ? argv[i + 1] : d;
};
const secs = Number(arg('secs', '60'));
const only = arg('only', 'narodni,old-town-square-near,parizska-near,wenceslas').split(',');
const vps = JSON.parse(
  readFileSync(new URL('../../perf/viewpoints.json', import.meta.url)),
).viewpoints.filter((v) => only.includes(v.id));
const browser = await chromium.launch({
  channel: 'msedge',
  headless: false,
  args: ['--enable-gpu', '--ignore-gpu-blocklist'],
});
const page = await (await browser.newContext({ viewport: { width: 1600, height: 900 } })).newPage();
page.on('pageerror', (e) => console.log('pageerror', e.message));
await page.goto('http://localhost:4173/?tier=medium&speed=1');
await page.waitForFunction(() => window.__praha?.ready?.(), null, { timeout: 180_000 });
const KEYS = [
  'insideTransit',
  'insideNew',
  'insideByTransit',
  'insideByCarSensed',
  'insideByCarStale',
  'collisions',
];
const rows = [];
for (const v of vps) {
  await page.evaluate(async (v) => {
    const p = window.__praha;
    const [h, m] = v.t.split(':').map(Number);
    if (v.season) p.setSeason(v.season);
    p.setTimeOfDay(h + m / 60);
    const e = v.at ? { x: v.at[0], z: v.at[1] } : await p.find(v.place, v.kind);
    p.look(e.x, e.z, v.distance, v.heading, v.pitch);
  }, v);
  await page.waitForTimeout(400);
  await page.waitForFunction(() => window.__praha.idle(), null, { timeout: 120_000 });
  await page.waitForTimeout(10_000); // seeding settles
  const a = await page.evaluate(() => window.__praha.sim().stats);
  await page.waitForTimeout(secs * 1000);
  const b = await page.evaluate(() => window.__praha.sim().stats);
  const inc = await page.evaluate(() => window.__praha.simQuery('incidents'));
  const min = (b.tick - a.tick) / 600; // game ticks at 10 Hz → minutes of simulated time at 1×
  const row = { id: v.id, min: +min.toFixed(2) };
  for (const k of KEYS)
    row[k] = +(((b.systems.traffic[k] ?? 0) - (a.systems.traffic[k] ?? 0)) / min).toFixed(1);
  // incident rows: [tick, time, type, x, z, kind a, kind b]
  const pairs = {};
  for (const x of inc)
    if (x[0] >= a.tick) pairs[`${x[2]}:${x[5]}>${x[6]}`] = (pairs[`${x[2]}:${x[5]}>${x[6]}`] ?? 0) + 1;
  for (const k in pairs) pairs[k] = +(pairs[k] / min).toFixed(1);
  row.perMin = pairs;
  console.log(JSON.stringify(row));
  rows.push(row);
}
await browser.close();
const out = arg('json', '');
if (out) writeFileSync(out, JSON.stringify(rows, null, 1));
