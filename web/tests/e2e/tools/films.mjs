// Dev check of the film sets (M9 plan C2): starts them all, and photographs each from beside its main camera at a moment of
// the scene (what the button of the film card shows) and from where one usually looks at the city. Needs a preview
// server on BASE. EVENTS=<file of `pp.py gatherings --films --out`>: these sets, without packing the area.
// LANDMARKS=<file of `pp.py landmarks --out`>: these landmark models.
//   node tests/e2e/tools/films.mjs <outdir> <"part of an id …"> ["?query"] [shares of the scene, 0–1, with commas]
import { chromium } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { contactSheet } from './sheet.mjs';

const [out, ids, query = '?weather=clear&t=21:30&season=summer&debug=1', shares = '0.5'] = process.argv.slice(2); // prettier-ignore
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, args: ['--enable-gpu', '--ignore-gpu-blocklist'] }); // prettier-ignore
let errors = 0;
/** A page with the city ready: each set gets its own, or a neighbour's people and lorries would still be there. */
async function open() {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  if (process.env.EVENTS)
    await page
      .context()
      .route('**/city_events.json*', (r) =>
        r.fulfill({ json: { version: 3, events: JSON.parse(readFileSync(process.env.EVENTS, 'utf8')) } }),
      );
  if (process.env.LANDMARKS)
    await page
      .context()
      .route('**/landmarks.json*', (r) =>
        r.fulfill({ json: JSON.parse(readFileSync(process.env.LANDMARKS, 'utf8')) }),
      );
  page.on('console', (m) => m.type() === 'error' && console.error('console', m.text().slice(0, 300)));
  page.on('pageerror', (e) => (errors++, console.error('pageerror', e.message)));
  await page.goto(new URL(query, process.env.BASE ?? 'http://localhost:4174/').href);
  await page.waitForFunction(() => document.documentElement.dataset.ready === '1', null, {
    timeout: 180_000,
  });
  await page.waitForFunction(() => window.__praha.app.streetEvents().length > 0, null, { timeout: 60_000 });
  await page.addStyleTag({ content: '#ui { opacity: 0 !important }' });
  return page;
}
const page = await open();
const parts = ids.split(' ');
const defs = await page.evaluate(
  (parts) =>
    window.__praha.app
      .streetEvents()
      .filter((d) => d.scene?.at && parts.some((p) => d.id.includes(p)))
      .map((d) => ({ id: d.id, key: d.scene.key, at: d.scene.at, len: d.scene.len })),
  parts,
);
const start = (page, id) =>
  page.evaluate((id) => window.__praha.app.agents.sim.post({ t: 'cityEvent', id }), id);
const state = (page, id) =>
  page.evaluate((id) => window.__praha.app.streetStats().find((e) => e.id === id && e.live) ?? null, id);
/** Looks at a place from the front (h), or a little beside it, where no roof is in the way. */
const clearView = (page, x, z, h, far, pitch, most) =>
  page.evaluate(
    ([x, z, h, m, p, most]) => {
      const app = window.__praha.app;
      let best = [Infinity, 0];
      const front = (Math.atan2(-Math.cos(h), Math.sin(h)) * 180) / Math.PI;
      for (let k = 0; k * 15 <= most; k++)
        for (const off of k ? [k * 15, -k * 15] : [0]) {
          const [a, e] = [((front + off) * Math.PI) / 180, (p * Math.PI) / 180];
          const g = app.tiles.heightAt(x, z) || 0;
          let over = Math.abs(off) / 100;
          for (let u = 0.15; u <= 1; u += 0.05) {
            const r = m * u * Math.cos(e);
            const roof = app.roofs.at(x - Math.sin(a) * r, z + Math.cos(a) * r);
            over += Math.max(0, roof + 1 - g - m * u * Math.sin(e));
          }
          if (over < best[0]) best = [over, front + off];
        }
      app.look(x, z, m, best[1], p, false);
    },
    [x, z, h, far, pitch, most],
  );
const shots = [];
async function shoot(d) {
  const page = await open();
  const [x, z, h] = d.at;
  await start(page, d.id);
  // near enough for the ground to be there, then the film camera's own view
  await page.evaluate(([x, z]) => window.__praha.app.look(x, z, 60, 0, 60, false), [x, z]);
  await page.waitForTimeout(1500);
  await page.evaluate((id) => window.__praha.app.filmView(id), d.id);
  await page.waitForTimeout(2200);
  let s = null;
  const shot = async (tag) => {
    const file = `${out}/${d.key}-${tag}.png`;
    await page.screenshot({ path: file });
    shots.push(file);
  };
  for (const share of shares.split(',').map(Number)) {
    for (let k = 0; k < 400 && !(s?.phase === 2 && s.a > d.len * share); k++) {
      if (k % 20 === 0 && !s) await start(page, d.id);
      await page.waitForTimeout(250);
      s = await state(page, d.id);
    }
    await shot(`scene${Math.round(share * 100)}`);
  }
  // the usual view, from the front, where no roof is in the way
  await clearView(page, x + Math.cos(h) * 3, z + Math.sin(h) * 3, h, 34, 36, 60);
  await page.waitForTimeout(700);
  await shot('far');
  console.log(d.key, JSON.stringify(s));
  await page.context().close();
}
// three at a time
const wait = [...defs];
await Promise.all(
  Array.from({ length: 3 }, async () => {
    for (let d = wait.shift(); d; d = wait.shift()) await shoot(d);
  }),
);
shots.sort();
// the car and the boat: from over the river, every few seconds
const run = await page.evaluate((parts) => {
  const d = window.__praha.app
    .streetEvents()
    .find((d) => d.track && d.kind === 'chase' && parts.some((p) => d.id.includes(p)));
  if (!d) return null;
  const n = d.track.length;
  return {
    id: d.id,
    h: Math.atan2(d.track[n - 2] - d.track[1], d.track[n - 3] - d.track[0]),
    side: Math.sign(d.river ?? 0),
    x: d.x,
    z: d.z,
  };
}, parts);
if (run && !process.env.CUES) {
  await page.evaluate(([x, z]) => window.__praha.app.look(x, z, 60, 0, 50, false), [run.x, run.z]);
  await start(page, run.id);
  const at = () =>
    page.evaluate(() => {
      const s = window.__praha.app.agents.sim;
      const c = s.events.find((e) => e.chase)?.chase;
      return c && c.cars.length ? { t: c.t, x: s.pos[c.cars[0] * 4], z: s.pos[c.cars[0] * 4 + 2] } : null;
    });
  let last = -3;
  for (let k = 0; k < 1600 && last < (run.side ? 34 : 70); k++) {
    const p = await at();
    if (!p || p.t < last + (run.side ? 3 : 5)) {
      await page.waitForTimeout(150);
      continue;
    }
    last = p.t;
    // (from the side of the water, or in the streets steeply from above)
    await page.evaluate(
      ([x, z, h, s]) => {
        const a = h + (s * Math.PI) / 2 + s * 0.35;
        const from = s ? (Math.atan2(-Math.cos(a), Math.sin(a)) * 180) / Math.PI : 0;
        window.__praha.app.look(
          x + Math.cos(h) * 6 * Math.abs(s),
          z + Math.sin(h) * 6 * Math.abs(s),
          s ? 36 : 45,
          from,
          s ? 24 : 72,
          false,
        );
      },
      [p.x, p.z, run.h, run.side],
    );
    await page.waitForTimeout(120);
    const file = `${out}/run-${String(Math.round(p.t)).padStart(2, '0')}.png`;
    await page.screenshot({ path: file });
    if (run.side) {
      // the race on the quay also from the road behind the car, and from over the river beside the boat
      for (const [name, back, off, up, atOn, atOff] of [
        ['road', -11, -1.5, 3.4, 16, 9],
        ['river', 0, 70, 4, 10, 44],
      ]) {
        const q = (await at()) ?? p;
        const [c, n] = [Math.cos(run.h), Math.sin(run.h)];
        const to = (on, o) => [q.x + c * on - n * o * run.side, q.z + n * on + c * o * run.side];
        await page.evaluate((v) => window.__praha.app.closeUp(...v), [...to(back, off), up, ...to(atOn, atOff), 0.8]); // prettier-ignore
        await page.waitForTimeout(60);
        const view = file.replace('.png', `-${name}.png`);
        await page.screenshot({ path: view });
        shots.push(view);
      }
    }
    shots.push(file);
  }
}
// what happens to the black cars: each cue from near, at moments after it began (CUES=1: only these)
if (run && !run.side) {
  const page = await open();
  await page.evaluate(([x, z]) => window.__praha.app.look(x, z, 60, 0, 50, false), [run.x, run.z]);
  await start(page, run.id);
  const names = ['', 'rocket', 'smoke', 'blast', 'slick', 'steam'];
  const seen = new Set();
  let line = [0, 0, 0];
  for (let k = 0; k < 2500; k++) {
    const c = await page.evaluate(() => {
      const v = window.__praha.app.agents.sim.events.find((e) => e.chase)?.chase;
      return v ? { t: v.t, cues: [...v.cues] } : null;
    });
    if (seen.size && (!c || c.t > 95)) break;
    let next = null;
    for (let i = 0; c && i < c.cues.length; i += 7)
      if (!seen.has(c.cues[i + 1]) && c.t < c.cues[i + 1] + 1.5) next ??= c.cues.slice(i, i + 7);
    if (!next) {
      await page.waitForTimeout(100);
      continue;
    }
    seen.add(next[1]);
    const [kind, from, , x0, z0, x1, z1] = next;
    // from the street itself, under the trees: behind it on the line the cars take
    if (x1) line = [x1, z1, Math.atan2(z1 - z0, x1 - x0)];
    const [tx, tz] = [x1 || x0, z1 || z0];
    const [co, si] = [Math.cos(line[2]), Math.sin(line[2])];
    const side = Math.max(-4, Math.min(4, (line[1] - tz) * co - (line[0] - tx) * si));
    await page.evaluate((v) => window.__praha.app.closeUp(...v), [tx - co * 14 - si * side, tz - si * 14 + co * side, 2.4, tx, tz, 1]); // prettier-ignore
    for (const after of [0.1, 0.5, 1.2, 2.5, 5]) {
      await page.waitForFunction(
        (t) => (window.__praha.app.agents.sim.events.find((e) => e.chase)?.chase.t ?? 1e9) >= t,
        from + after,
        { timeout: 400_000 },
      );
      const file = `${out}/cue-${String(Math.round(from)).padStart(2, '0')}-${names[kind]}-${after}.png`;
      await page.screenshot({ path: file });
      shots.push(file);
    }
  }
}
await contactSheet(browser, shots, `${out}/_sheet.png`);
await browser.close();
if (errors) process.exit(1);
