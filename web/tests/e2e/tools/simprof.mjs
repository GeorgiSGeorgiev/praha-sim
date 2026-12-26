// Sim tick per system at perf viewpoints: node tests/e2e/tools/simprof.mjs [--speed 0|1|4] [--secs 12]
//   [--only id,id] [--base http://localhost:4173/] [--query k=v&k=v] [--json out.json]
// Needs a preview of the current build (npx vite preview --port 4173). Prints one row per viewpoint:
// tick mean (EMA) and max, agents, and each system's smoothed ms (sim/core.ts sysMs). Speed 0 is what
// `npm run perf` measures (?pause=1&weather=clear); speed 1 is play at 1×.
import { chromium } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';

const arg = (n, d) => {
  const i = process.argv.indexOf(`--${n}`);
  return i < 0 ? d : process.argv[i + 1];
};
const base = arg('base', 'http://localhost:4173/');
const speed = arg('speed', '0');
const secs = Number(arg('secs', '12'));
const only = arg('only', '')?.split(',').filter(Boolean) ?? [];
const query = arg('query', '');
const vps = JSON.parse(
  readFileSync(new URL('../../perf/viewpoints.json', import.meta.url)),
).viewpoints.filter((v) =>
  only.length
    ? only.includes(v.id)
    : ['old-town-hall-tower', 'narodni', 'old-town-square-near', 'wenceslas', 'parizska-near'].includes(v.id),
);
const browser = await chromium.launch({
  channel: 'msedge',
  args: ['--enable-gpu', '--ignore-gpu-blocklist'],
});
const page = await (await browser.newContext({ viewport: { width: 1920, height: 1080 } })).newPage();
page.on('pageerror', (e) => console.log('pageerror', e.message));
const sp = speed === '0' ? 'pause=1&weather=clear' : `speed=${speed}`;
await page.goto(`${base}?tier=medium&${sp}${query ? `&${query}` : ''}`);
await page.waitForFunction(() => window.__praha?.ready?.(), null, { timeout: 180_000 });
const rows = [];
for (const v of vps) {
  await page.evaluate(async (v) => {
    const p = window.__praha;
    const [h, m] = v.t.split(':').map(Number);
    if (v.season) p.setSeason(v.season);
    p.setTimeOfDay(h + m / 60);
    const e = v.at || !v.place ? { x: v.at?.[0] ?? 0, z: v.at?.[1] ?? 0 } : await p.find(v.place, v.kind);
    p.look(e.x, e.z, v.distance, v.heading, v.pitch);
  }, v);
  await page.waitForTimeout(400);
  await page.waitForFunction(() => window.__praha.idle(), null, { timeout: 120_000 });
  await page.waitForTimeout(secs * 1000);
  const st = await page.evaluate(() => window.__praha.sim().stats);
  const win = await page.evaluate(() => window.__praha.simQuery('window'));
  const sys = Object.fromEntries(Object.entries(st.systems).map(([k, s]) => [k, +(s.ms ?? 0).toFixed(2)]));
  const row = {
    id: v.id,
    tick: +st.tickMs.toFixed(2),
    max: +st.tickMsMax.toFixed(1),
    agents: st.agents,
    sys,
  };
  rows.push({ ...row, systems: st.systems, win });
  console.log(JSON.stringify(row));
}
const out = arg('json', '');
if (out) writeFileSync(out, JSON.stringify(rows, null, 1));
await browser.close();
