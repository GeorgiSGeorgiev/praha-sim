// Frame-time A/B by scene part: node tests/e2e/tools/frameprof.mjs [--only id,id] [--ms 4000]
//   [--base http://localhost:4173/] [--query k=v] [--json out.json] [--parts a,b]
//   parts may also be the name of an object (stops, road-crossings), a level of detail ("lod 2"),
//   "all", or several at once ("lod 1+lod 2+props")
//   "gardens" is everything of the gardens; --views <file.json>: other viewpoints (as npm run perf takes)
//   --novsync: frames do not wait for the screen, so that small savings show
//   --census: no times, but what is drawn (draw calls and triangles by part and LOD)
// Needs a preview of the current build. Headed Edge (like `npm run perf` on Windows: headless rAF pacing
// is irregular). At each perf viewpoint it measures the mean frame time and the main thread's time in the
// app's frame loop ("cpu": from the frame's rAF timestamp to a rAF callback queued after the app's) with
// everything shown, then with one part hidden at a time (its draw and shadow passes go). Last, the sim
// worker is stopped and every viewpoint is measured again with agents hidden: the worker's share of the
// CPU. Means, not p95: frames are quantised to vsync steps.
import { chromium } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';

const arg = (n, d) => {
  const i = process.argv.indexOf(`--${n}`);
  return i < 0 ? d : process.argv[i + 1];
};
const base = arg('base', 'http://localhost:4173/');
const MS = Number(arg('ms', '4000'));
const only = arg('only', '').split(',').filter(Boolean);
const query = arg('query', '');
const PARTS = arg(
  'parts',
  'agents,terrain,roads,walls,bridges,water,buildings,kits,landmarks,trees,props,lenses,other',
).split(',');
const vps = JSON.parse(
  readFileSync(arg('views', null) ?? new URL('../../perf/viewpoints.json', import.meta.url)),
).viewpoints.filter((v) =>
  only.length
    ? only.includes(v.id)
    : arg('views', null) ||
      ['old-town-square', 'narodni', 'old-town-hall-tower', 'parizska-near', 'wenceslas'].includes(v.id),
);
const browser = await chromium.launch({
  channel: 'msedge',
  headless: false,
  args: [
    '--enable-gpu',
    '--ignore-gpu-blocklist',
    ...(process.argv.includes('--novsync') ? ['--disable-gpu-vsync', '--disable-frame-rate-limit'] : []),
    '--disable-renderer-backgrounding',
    '--disable-background-timer-throttling',
    '--disable-features=CalculateNativeWinOcclusion',
  ],
});
const page = await (await browser.newContext({ viewport: { width: 1920, height: 1080 } })).newPage();
page.on('pageerror', (e) => console.log('pageerror', e.message));
await page.goto(`${base}?tier=medium&pause=1&weather=clear&debug=1${query ? `&${query}` : ''}`);
await page.waitForFunction(() => window.__praha?.ready?.() && window.__praha.sim().ready, null, {
  timeout: 180_000,
});
// part classifier: every object in the scene graph gets a part name by its own or an ancestor's name
await page.evaluate(() => {
  const app = window.__praha.app;
  const scene = (() => {
    let o = app.agents.tunnels.mesh;
    while (o.parent) o = o.parent;
    return o;
  })();
  const partOf = (o) => {
    const n = o.name || '';
    for (let q = o; q; q = q.parent) if (q.name === 'gardens') return 'gardens';
    if (n === 'terrain') return 'terrain';
    if (n === 'roads') return 'roads';
    if (n === 'walls') return 'walls';
    if (n === 'bridges') return 'bridges';
    if (n === 'water') return 'water';
    if (n.startsWith('buildings')) return 'buildings';
    if (n === 'kits') return 'kits';
    if (n.startsWith('landmarks')) return 'landmarks';
    if (n.startsWith('trees')) return 'trees';
    if (n === 'traffic-lens' || n.startsWith('path-lens') || n === 'context-ground') return 'lenses';
    return null;
  };
  const agentObjs = new Set([...(app.agents.layer?.objects() ?? []), app.agents.tunnels.mesh]);
  const props = new Set(); // street props, portals and other unnamed top-level meshes
  window.__prof = {
    hide(part) {
      const hidden = [];
      scene.traverse((o) => {
        if (!o.isMesh && !o.isPoints && !o.isLine && !o.isInstancedMesh) return;
        let p = partOf(o);
        if (!p && agentObjs.has(o)) p = 'agents';
        if (!p && o.parent === scene) p = o.isMesh || o.isInstancedMesh ? 'props' : 'other';
        if (!p) {
          // inside a tile group but unnamed (terrain steps, portals, railings…): 'other'
          p = 'other';
        }
        if (
          o.visible &&
          part
            .split('+')
            .some((q) => q === 'all' || p === q || o.name === q || o.parent?.name.endsWith(` ${q}`))
        ) {
          // (by its layer: some layers set `visible` anew every frame)
          hidden.push([o, o.layers.mask]);
          o.layers.mask = 0;
        }
      });
      this.restore = () => hidden.forEach(([o, mask]) => (o.layers.mask = mask));
      return hidden.length;
    },
    restore() {},
    /** What is drawn, by part and object: [draw calls, thousand triangles] (frame's own culling). */
    census() {
      const n = {};
      const undo = [];
      const part = (o) => {
        const q = partOf(o) ?? (agentObjs.has(o) ? 'agents' : o.parent === scene ? 'props' : 'other');
        const lod = /lod (\d)/.exec(o.parent?.name ?? '')?.[1];
        return q + (lod ? ` lod${lod}` : ` ${o.name || o.type}`);
      };
      scene.traverse((o) => {
        if (!o.isMesh && !o.isPoints && !o.isLine) return;
        const was = o.onAfterRender;
        o.onAfterRender = function (r, sc, cam, g, m, group) {
          was.call(this, r, sc, cam, g, m, group);
          const all = (g.index ?? g.attributes.position).count;
          const c = Math.min(all, g.drawRange.count) / 3;
          const q = (n[part(o)] ??= [0, 0]);
          q[0]++;
          q[1] +=
            (c * (o.isInstancedMesh ? o.count : (g.instanceCount ?? 1) < 1e9 ? (g.instanceCount ?? 1) : 1)) /
            1000;
        };
        undo.push(() => (o.onAfterRender = was));
      });
      return new Promise((done) =>
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            undo.forEach((f) => f());
            done(
              Object.entries(n)
                .sort((a, b) => b[1][1] - a[1][1])
                .slice(0, 60)
                .map(([k, [d, t]]) => `${k}: ${d} draws ${t.toFixed(0)}k`),
            );
          }),
        ),
      );
    },
    props,
  };
});
const measure = () =>
  page.evaluate(
    (ms) =>
      new Promise((resolve) => {
        const d = [];
        const cpu = [];
        let last = performance.now();
        const t0 = last;
        const step = (now) => {
          // queued after the app's loop callback for this frame: time spent in the app's loop
          cpu.push(performance.now() - now);
          d.push(now - last);
          last = now;
          if (now - t0 < ms) requestAnimationFrame(step);
          else {
            const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
            resolve({ mean: +mean(d.slice(1)).toFixed(2), cpu: +mean(cpu.slice(1)).toFixed(2), n: d.length });
          }
        };
        requestAnimationFrame(step);
      }),
    MS,
  );
const goTo = async (v) => {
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
  await page.waitForTimeout(2500);
};
const rows = [];
for (const v of vps) {
  await goTo(v);
  if (process.argv.includes('--census')) {
    console.log(v.id, await page.evaluate(() => window.__prof.census()));
    continue;
  }
  const row = { id: v.id, base: await measure() };
  for (const part of PARTS) {
    const n = await page.evaluate((p) => window.__prof.hide(p), part);
    await page.waitForTimeout(300);
    row[part] = n ? { ...(await measure()), objs: n } : null;
    await page.evaluate(() => window.__prof.restore());
  }
  row.base2 = await measure();
  rows.push(row);
  console.log(JSON.stringify(row));
}
if (process.argv.includes('--census')) {
  await browser.close();
  process.exit(0);
}
// the worker's share: stop the sim, hide agents
await page.evaluate(() => window.__praha.app.agents.sim.worker.terminate());
for (const v of vps) {
  await goTo(v);
  await page.evaluate(() => window.__prof.hide('agents'));
  const r = { id: v.id, noWorkerNoAgents: await measure() };
  await page.evaluate(() => window.__prof.restore());
  rows.push(r);
  console.log(JSON.stringify(r));
}
// summary: Δ mean (ms) per part, averaged over the viewpoints
const sum = {};
for (const r of rows.filter((r) => r.base)) {
  const b = (r.base.mean + r.base2.mean) / 2;
  for (const p of PARTS) if (r[p]) (sum[p] ??= []).push(b - r[p].mean);
}
console.log('saving per part (ms, mean over viewpoints):');
for (const [p, a] of Object.entries(sum))
  console.log(`  ${p}: ${(a.reduce((x, y) => x + y, 0) / a.length).toFixed(2)}`);
const out = arg('json', '');
if (out) writeFileSync(out, JSON.stringify(rows, null, 1));
await browser.close();
