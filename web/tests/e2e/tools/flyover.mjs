// Dev check of the flyovers (M9 part 9) in the real city: flies pieces of each, and tells how near the camera came to
// anything solid, how fast it turned, whether it jumped, the frame times, and how many tiles were still loading. Needs a
// preview server on BASE.
//   node tests/e2e/tools/flyover.mjs <outdir> [seconds a piece] [modes] ["x,z x,z …" where the pieces begin] ["?query"]
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { contactSheet } from './sheet.mjs';

const [out, secs = '40', modes = 'now,long,year', at = '-560,2400 -1500,-500 100,-100 1900,700', query = '?weather=clear&t=15:00&season=summer&debug=1'] = process.argv.slice(2); // prettier-ignore
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, args: ['--enable-gpu', '--ignore-gpu-blocklist'] }); // prettier-ignore
const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
page.on('pageerror', (e) => console.error('pageerror', e.message));
await page.goto(new URL(query, process.env.BASE ?? 'http://localhost:4173/').href);
await page.waitForFunction(() => document.documentElement.dataset.ready === '1', null, { timeout: 180_000 });
await page.evaluate(() => {
  const app = window.__praha.app;
  const F = (window.__fly = { rows: null });
  let was = null;
  let went = 0;
  const update = app.flyover.update.bind(app.flyover);
  app.flyover.update = (dt) => ((went = Math.min(dt, 0.1)), update(dt));
  app.onFrame(() => {
    if (!F.rows) return void (was = null);
    const c = app.rig.camera.position;
    const t = performance.now();
    const row = {
      t,
      x: c.x,
      y: c.y,
      z: c.z,
      clear: c.y - app.roofs.at(c.x, c.z),
      place: app.flyover.state.place,
    };
    row.turn = Math.abs(app.flyover.turning);
    row.loading = app.tiles.stats().loading;
    // (a soft cut to another place is no jump)
    if (was && was.place === row.place) {
      row.ms = t - was.t;
      row.v = [c.x - was.x, c.y - was.y, c.z - was.z].map((d) => d / Math.max(1e-3, went));
      if (was.v) row.hop = Math.hypot(...row.v.map((q, k) => q - was.v[k])) / 60;
    }
    F.rows.push((was = row));
  });
});
const table = [];
const shots = [];
for (const mode of modes.split(','))
  for (const [n, p] of (mode === 'now' ? ['0,0'] : at.split(' ')).entries()) {
    const [x, z] = p.split(',').map(Number);
    await page.evaluate(([x, z]) => window.__praha.fly(x, z, 300, 0, 40), [x, z]);
    await page.waitForTimeout(3000);
    await page.evaluate((m) => window.__praha.app.flyover.start(m), mode);
    await page.waitForTimeout(700);
    await page.evaluate(() => (window.__fly.rows = []));
    const time = Number(secs) * (mode === 'now' ? 3 : 1);
    const many = mode === 'now' ? 6 : 3;
    for (let k = 0; k < many; k++) {
      await page.waitForTimeout((1000 * time) / many);
      const file = `${out}/${mode}-${n}-${k}.png`;
      await page.screenshot({ path: file });
      shots.push(file);
    }
    const r = await page.evaluate(() => {
      const rows = window.__fly.rows;
      window.__fly.rows = null;
      window.__praha.app.flyover.stop();
      const top = (f) => rows.reduce((m, q) => Math.max(m, f(q) ?? 0), 0);
      const ms = rows.map((q) => q.ms ?? 0).sort((a, b) => a - b);
      return {
        s: +((rows.at(-1).t - rows[0].t) / 1000).toFixed(0),
        lowest: +rows.reduce((m, q) => Math.min(m, q.clear), 999).toFixed(1),
        turn: +((top((q) => q.turn) * 180) / Math.PI).toFixed(1),
        hop: +top((q) => q.hop).toFixed(3),
        p50: +ms[ms.length >> 1].toFixed(1),
        p95: +ms[Math.floor(ms.length * 0.95)].toFixed(1),
        worst: +ms.at(-1).toFixed(0),
        loading: top((q) => q.loading),
      };
    });
    table.push({ what: `${mode} ${p}`, ...r });
    console.log(JSON.stringify(table.at(-1)));
    await page.waitForTimeout(600);
  }
console.table(table);
await contactSheet(browser, shots, `${out}/_sheet.png`);
await browser.close();
if (table.some((r) => r.lowest < 8 || r.hop > 0.3)) process.exit(1);
