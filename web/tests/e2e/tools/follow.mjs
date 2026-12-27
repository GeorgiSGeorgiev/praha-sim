// Dev check of the follow camera (M9 part 8) in the real city: goes with many people, vehicles and animals, and
// tells for each how close the camera came to anything solid, how fast it turned and jumped, and how long the followed one
// was hidden. Needs a preview server on BASE.
//   node tests/e2e/tools/follow.mjs <outdir> [seconds each] [how many of each] ["x,z"] ["?query"]
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { KIND } from '../../../src/sim/kinds.ts';
import { contactSheet } from './sheet.mjs';

const [out, secs = '40', count = '3', at = '-60,120', query = '?weather=clear&t=11:00&season=summer&debug=1'] = process.argv.slice(2); // prettier-ignore
mkdirSync(out, { recursive: true });
const [cx, cz] = at.split(',').map(Number);
const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, args: ['--enable-gpu', '--ignore-gpu-blocklist'] }); // prettier-ignore
const page = await (await browser.newContext({ viewport: { width: 960, height: 640 } })).newPage();
page.on('pageerror', (e) => console.error('pageerror', e.message));
await page.goto(new URL(query, process.env.BASE ?? 'http://localhost:4173/').href);
await page.waitForFunction(() => document.documentElement.dataset.ready === '1', null, { timeout: 180_000 });
await page.addStyleTag({ content: '.panel, footer, .toast-slot { display: none !important; }' });
await page.evaluate(([x, z]) => window.__praha.fly(x, z, 260, 20, 50), [cx, cz]);
await page.waitForTimeout(9000);

await page.evaluate(() => {
  const app = window.__praha.app;
  const F = (window.__follow = { rows: null });
  let was = null;
  // (the time the camera itself went on by: two frames may come right after each other)
  let went = 0;
  const update = app.follow.update.bind(app.follow);
  app.follow.update = (now, dt) => ((went = Math.min(dt, 0.1)), update(now, dt));
  app.onFrame(() => {
    const p = app.follow.plan;
    if (!p || !F.rows) return void (was = null);
    const t = performance.now() / 1000;
    const c = app.rig.camera.position;
    const f = app.follow.at;
    // is something solid between the camera and the followed one?
    let hidden = false;
    for (let k = 1; k < 24 && !hidden; k++) {
      const u = k / 24;
      const y = c.y + (p.at[1] - c.y) * u;
      const h = app.roofs.at(c.x + (p.at[0] - c.x) * u, c.z + (p.at[2] - c.z) * u);
      hidden = h > y + 0.3 && h > f.y + 0.6;
    }
    const row = {
      t,
      x: c.x,
      y: c.y,
      z: c.z,
      h: p.heading,
      clear: c.y - app.roofs.at(c.x, c.z),
      hidden,
      there: p.there,
    };
    if (was) {
      const dt = Math.max(1e-3, went);
      row.dt = t - was.t;
      row.v = [(c.x - was.x) / dt, (c.y - was.y) / dt, (c.z - was.z) / dt];
      const d = row.h - was.h;
      row.w = Math.abs(d - 2 * Math.PI * Math.round(d / (2 * Math.PI))) / dt;
      if (was.v) row.hop = Math.hypot(...row.v.map((q, k) => q - was.v[k])) / 60;
    }
    F.rows.push((was = row));
  });
});

const pick = (kind) =>
  page.evaluate(
    ([kind, cx, cz]) => {
      const app = window.__praha.app;
      const { sim } = app.agents;
      const out = [];
      if (kind === 'bird' || kind === 'dog') {
        for (let k = 0; k < 90 && kind === 'bird'; k++)
          for (const i of [0, 3]) if (app.animalAt(`bird:${k}:${i}`)) out.push({ animal: `bird:${k}:${i}` });
        for (let s = 0; s < sim.n && kind === 'dog'; s++)
          if (sim.id[s] && app.animalAt(`dog:${sim.id[s]}`)) out.push({ animal: `dog:${sim.id[s]}` });
        return out;
      }
      const wanted = { person: (k) => window.__peds(k), car: (k) => k === 1, tram: (k) => window.__trams.has(k), bus: (k) => window.__buses.has(k) }[kind]; // prettier-ignore
      for (let s = 0; s < sim.n; s++) {
        if (!sim.id[s] || sim.presence[s] < 0.9 || sim.flags[s] & window.__skip) continue;
        const d = Math.hypot(sim.pos[4 * s] - cx, sim.pos[4 * s + 2] - cz);
        if (d < 380 && wanted(sim.kind[s])) out.push({ agent: sim.id[s] });
      }
      return out;
    },
    [kind, cx, cz],
  );

const shots = [];
const table = [];
await page.evaluate((K) => {
  window.__trams = new Set([K.tramHead, K.tramT3, K.tram52Head]);
  window.__buses = new Set([K.bus, K.trolleybus]);
  window.__peds = (k) => k >= K.ped && k < K.ped + 13;
  window.__skip = 5; // FLAG_LEAVING, FLAG_UNDERGROUND: the game refuses these too
}, KIND);
for (const kind of ['person', 'car', 'tram', 'bird', 'dog', 'bus']) {
  for (let n = 0; n < Number(count); n++) {
    await page.evaluate(([x, z]) => window.__praha.fly(x, z, 260, 20, 50), [cx, cz]);
    await page.waitForTimeout(7000);
    const all = await pick(kind);
    if (!all.length) {
      console.log(`${kind}: none here`);
      break;
    }
    const ref = all[(n * 7 + 3) % all.length];
    const ok = await page.evaluate((r) => {
      window.__follow.rows = [];
      return window.__praha.app.follow.start(r);
    }, ref);
    if (!ok) continue;
    const half = (Number(secs) * 1000) / 2;
    for (const k of [1, 2]) {
      await page.waitForTimeout(half);
      const file = `${out}/${kind}-${n}-${k}.png`;
      await page.screenshot({ path: file });
      shots.push(file);
    }
    const r = await page.evaluate(() => {
      const app = window.__praha.app;
      const all = window.__follow.rows;
      window.__follow.rows = null;
      const lost = app.follow.state.lost;
      app.follow.stop();
      // (its way there over the roofs apart from the following itself)
      const come = all.filter((q) => !q.there);
      const from = all.find((q) => q.there)?.t ?? Infinity;
      const rows = all.filter((q) => q.t > from + 1);
      const top = (f) => rows.reduce((m, q) => Math.max(m, f(q) ?? 0), 0);
      const sorted = rows.map((q) => q.dt ?? 0).sort((a, b) => a - b);
      return {
        s: rows.length ? +(rows.at(-1).t - rows[0].t).toFixed(1) : 0,
        lowest: +rows.reduce((m, q) => Math.min(m, q.clear), 99).toFixed(2),
        turn: +((top((q) => q.w) * 180) / Math.PI).toFixed(0),
        hop: +top((q) => q.hop).toFixed(2),
        hidden: +((100 * rows.filter((q) => q.hidden).length) / Math.max(1, rows.length)).toFixed(0),
        ms: +(1000 * (sorted[sorted.length >> 1] ?? 0)).toFixed(0),
        comes: come.length ? +(come.at(-1).t - come[0].t).toFixed(1) : 0,
        comeHop: +come.reduce((m, q) => Math.max(m, q.hop ?? 0), 0).toFixed(2),
        lost,
      };
    });
    table.push({ what: `${kind} ${ref.agent ?? ref.animal}`, ...r });
    console.log(JSON.stringify(table.at(-1)));
  }
}
console.table(table);
await contactSheet(browser, shots, `${out}/_sheet.png`);
await browser.close();
if (table.some((r) => r.lowest < 0)) process.exit(1);
