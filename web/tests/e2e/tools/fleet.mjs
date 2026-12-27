// Dev picture: vehicles (or people) of the given kinds side by side on Old Town Square, everyday ones beside rare ones,
// to compare their level of detail (M9 parts 10–12). Needs a preview server on BASE; the picture is a real frame.
// ZOOM=3 looks closer than the camera may go.
//   node tests/e2e/tools/fleet.mjs <outfile.png> "<rows of kinds: 1,100,101;110,111>" [distance] [gap m] [heading] ["?query"]
import { chromium } from '@playwright/test';

const [out, rowsArg, dist = '34', gap = '2.2', heading = '20', query = '?pause=1&weather=clear&t=11:00&season=summer&debug=1'] = process.argv.slice(2); // prettier-ignore
const rows = rowsArg.split(';').map((r) => r.split(',').map(Number));
const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, args: ['--enable-gpu', '--ignore-gpu-blocklist'] }); // prettier-ignore
const page = await (await browser.newContext({ viewport: { width: 1600, height: 900 } })).newPage();
page.on('pageerror', (e) => console.error('pageerror', e.message));
await page.goto(new URL(query, process.env.BASE ?? 'http://localhost:4173/').href);
await page.waitForFunction(() => document.documentElement.dataset.ready === '1', null, { timeout: 180_000 });
await page.addStyleTag({ content: '#ui { display: none !important; }' });
const { KIND_LOOK } = await import('../../../src/sim/kinds.ts');
const list = [];
let z = 0;
for (const r of rows) {
  const deep = Math.max(...r.map((k) => KIND_LOOK[k].length));
  const wide = r.reduce((s, k) => s + KIND_LOOK[k].width + Number(gap), -Number(gap));
  let x = -wide / 2;
  for (const k of r) {
    const w = KIND_LOOK[k].width;
    list.push([k, x + w / 2, z + deep / 2]);
    x += w + Number(gap);
  }
  z += deep + Number(gap);
}
for (const v of list) v[2] -= z / 2;
await page.evaluate(
  ([list, dist, heading]) => {
    const [cx, cz] = [-20, 25];
    const layer = window.__praha.app.agents.layer;
    const n = list.length;
    const fake = {
      n,
      id: Uint32Array.from(list, (_, i) => 1000 + i * 3),
      kind: Uint8Array.from(list, (v) => v[0]),
      flags: new Uint32Array(n).fill(16), // FLAG_DRAPE
      presence: new Float32Array(n).fill(1),
      pos: Float32Array.from(list.flatMap(([, x, z]) => [cx + x, 0, cz + z, Math.PI / 2])),
    };
    const update = layer.update.bind(layer);
    layer.update = (sim, ...a) => update(Object.assign(Object.create(sim), fake), ...a);
    window.__praha.look(cx, cz, dist, heading, 24);
  },
  [list, Number(dist), Number(heading)],
);
if (process.env.ZOOM)
  await page.evaluate((zoom) => {
    const app = window.__praha.app;
    app.onFrame(() => {
      const c = app.rig.camera;
      if (c.zoom === zoom) return;
      c.zoom = zoom;
      c.updateProjectionMatrix();
    });
  }, Number(process.env.ZOOM));
await page.waitForTimeout(6000);
await page.screenshot({ path: out });
await browser.close();
console.log(`${list.length} side by side in ${out}`);
