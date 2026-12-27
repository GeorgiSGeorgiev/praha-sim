// Dev check of the street events (M9 parts 13 and 14): starts protests, marches, parades, gatherings and film sets one
// after the other in the real city, takes a picture from afar and one from near by, and tells how many people were
// drawn, how many streets were shut and how long a frame took. Needs a preview server on BASE.
//   node tests/e2e/tools/events.mjs <outdir> <"id id …" or a pool (protest, film)> [seconds before the picture] ["?query"] [near m]
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { contactSheet } from './sheet.mjs';

const [out, ids = 'protest film', secs = '60', query = '?weather=clear&t=14:00&season=summer&debug=1', near = '16'] = process.argv.slice(2); // prettier-ignore
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, args: ['--enable-gpu', '--ignore-gpu-blocklist'] }); // prettier-ignore
const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
let errors = 0;
page.on('pageerror', (e) => (errors++, console.error('pageerror', e.message)));
await page.goto(new URL(query, process.env.BASE ?? 'http://localhost:4174/').href);
await page.waitForFunction(() => document.documentElement.dataset.ready === '1', null, { timeout: 180_000 });
await page.waitForFunction(() => window.__praha.app.streetEvents().length > 0, null, { timeout: 60_000 });
await page.addStyleTag({ content: '#ui { opacity: 0 !important }' });
const table = [];
const shots = [];
for (const spec of ids.split(' ')) {
  const [id, own] = spec.split(':');
  const def = await page.evaluate((id) => {
    const d = window.__praha.app.streetEvents().find((q) => q.id === id);
    return d ? { x: d.x, z: d.z } : null;
  }, id);
  if (def) await page.evaluate(([x, z]) => window.__praha.fly(x, z, 120, 30, 40), [def.x, def.z]);
  await page.waitForTimeout(4000);
  const begun = await page.evaluate(() =>
    Math.max(0, ...window.__praha.app.agents.sim.events.map((e) => e.id)),
  );
  const row = () =>
    page.evaluate((begun) => {
      const e = window.__praha.app.agents.sim.events.filter((q) => q.def && q.id > begun).at(-1);
      return e ? { def: e.def, x: e.x, z: e.z, chase: e.chase ?? null, stage: e.stage } : null;
    }, begun);
  // (it waits for the ground of the one before to be free)
  let r = null;
  for (let k = 0; k < 30 && !r; k++) {
    await page.evaluate((id) => window.__praha.app.agents.sim.post({ t: 'cityEvent', id }), id);
    await page.waitForTimeout(4000);
    r = await row();
  }
  if (!r) {
    console.log(`${id}: did not begin`);
    continue;
  }
  await page.evaluate(([x, z]) => window.__praha.app.look(x, z, 90, 30, 35, false), [r.x, r.z]);
  await page.waitForTimeout(Number(own ?? secs) * 1000);
  const name = r.def.replace(/[^a-z0-9]+/gi, '-');
  for (const [tag, dist, pitch] of [
    ['far', 70, 62],
    ['near', Number(near), 32],
  ]) {
    r = (await row()) ?? r;
    // (the chase: where the agent's car is)
    const at = await page.evaluate((r) => {
      const s = window.__praha.app.agents.sim;
      const c = r.chase?.cars?.[0];
      return c >= 0 && c !== undefined ? [s.pos[c * 4], s.pos[c * 4 + 2]] : [r.x, r.z];
    }, r);
    // from a side where no roof is in the way
    await page.evaluate(
      ([x, z, d, p]) => {
        const app = window.__praha.app;
        const g = app.tiles.heightAt(x, z) || 0;
        let best = [Infinity, 30];
        for (let h = 0; h < 360; h += 15) {
          const [a, e] = [(h * Math.PI) / 180, (p * Math.PI) / 180];
          let over = 0;
          for (let u = 0.1; u <= 1; u += 0.05) {
            const r = d * u * Math.cos(e);
            const top = app.roofs.at(x - Math.sin(a) * r, z + Math.cos(a) * r);
            over += Math.max(0, top + 1 - g - d * u * Math.sin(e));
          }
          if (over < best[0]) best = [over, h];
        }
        app.look(x, z, d, best[1], p, false);
      },
      [...at, dist, pitch],
    );
    await page.waitForTimeout(r.chase ? 300 : 2500);
    const file = `${out}/${name}-${tag}.png`;
    await page.screenshot({ path: file });
    shots.push(file);
  }
  const s = await page.evaluate(async () => {
    const app = window.__praha.app;
    const ms = [];
    let was = performance.now();
    await new Promise((done) => {
      const off = app.onFrame(() => {
        const t = performance.now();
        ms.push(t - was);
        was = t;
        if (ms.length > 60) {
          if (typeof off === 'function') off();
          done();
        }
      });
    });
    ms.sort((a, b) => a - b);
    const q = await app.agents.sim.query('gatherings');
    return { ms: +ms[30].toFixed(1), stats: app.streetStats(), running: q?.running ?? null };
  });
  table.push({
    id: r.def,
    people: s.stats.at(-1)?.people,
    frame: s.ms,
    shut: s.running?.at(-1)?.shut,
    t: s.stats.at(-1)?.t,
  });
  console.log(
    JSON.stringify(table.at(-1)),
    s.running?.at(-1)?.chase ? JSON.stringify(s.running.at(-1).chase) : '',
  );
  await page.evaluate((id) => window.__praha.app.agents.sim.post({ t: 'cityEvent', id, end: true }), r.def);
}
console.table(table);
await contactSheet(browser, shots, `${out}/_sheet.png`);
await browser.close();
if (errors) process.exit(1);
