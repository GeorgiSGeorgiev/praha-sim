// Dev check of the action on a film set (user 2026-12-27): stops the clock at given seconds of the take and photographs
// each moment from several sides, so that contact, blows, shots and explosions can be looked at one by one.
// Needs a preview server on BASE. EVENTS=<file of `pp.py gatherings --films --out`>: these sets, without packing.
//   node tests/e2e/tools/film-frames.mjs <outdir> <"part of an id"> <"?query"> <seconds: 1,2.5,4-6/0.5> ["cam|cam"]
// A camera is x,z,up,x,z,up (eye, what it looks at) in the frame of the scene; "main" is the button of the card;
// "@i,far,up,turn" keeps by actor i. FALL=1: also reports what does not touch the ground (window.__praha.app.contacts).
import { chromium } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { contactSheet } from './sheet.mjs';

const [out, part, query, seconds, cams = 'main'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const times = seconds.split(',').flatMap((q) => {
  const [span, step] = q.split('/');
  const [a, b] = span.split('-').map(Number);
  if (b === undefined) return [a];
  return Array.from({ length: Math.round((b - a) / (step ?? 1)) + 1 }, (_, k) => a + k * (step ?? 1));
});
const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, args: ['--enable-gpu', '--ignore-gpu-blocklist'] }); // prettier-ignore
const size = process.env.SIZE?.split('x').map(Number) ?? [960, 600];
const page = await (await browser.newContext({ viewport: { width: size[0], height: size[1] } })).newPage();
if (process.env.EVENTS)
  await page
    .context()
    .route('**/city_events.json*', (r) =>
      r.fulfill({ json: { version: 3, events: JSON.parse(readFileSync(process.env.EVENTS, 'utf8')) } }),
    );
page.on('console', (m) => m.type() === 'error' && console.error('console', m.text().slice(0, 600)));
page.on('pageerror', (e) => console.error('pageerror', e.message));
await page.goto(new URL(query, process.env.BASE ?? 'http://localhost:4174/').href);
await page.waitForFunction(() => document.documentElement.dataset.ready === '1', null, { timeout: 180_000 });
await page.waitForFunction(() => window.__praha.app.streetEvents().length > 0, null, { timeout: 60_000 });
await page.addStyleTag({ content: '#ui { opacity: 0 !important }' });
const id = await page.evaluate((p) => {
  const { app } = window.__praha;
  const d = app.streetEvents().find((d) => d.scene?.at && d.id.includes(p));
  app.look(d.scene.at[0], d.scene.at[1], 60, 0, 60, false);
  app.agents.sim.post({ t: 'cityEvent', id: d.id });
  // the clock runs fast up to the slate, then as it does, and stands still at the moment asked for
  window.__at = null;
  const loop = () => {
    const s = app.streetStats().find((e) => e.id === d.id && e.live);
    if (window.__at !== null && s) {
      const there = s.phase === 2 && s.a >= window.__at;
      const past = s.phase > 2 && window.__at < 900;
      app.clock.speed = there ? 0 : s.phase === 2 || s.phase === 1 || past ? 1 : 16;
      window.__there = there ? s.a : null;
      if (there) window.__at = null;
    }
    requestAnimationFrame(loop);
  };
  loop();
  return d.id;
}, part);
await page.waitForTimeout(2500);
const aim = (cam) =>
  page.evaluate(
    ([id, cam]) => {
      const { app } = window.__praha;
      if (cam === 'main') return app.filmView(id, false);
      const [x0, z0, h0] = app.streetEvents().find((d) => d.id === id).scene.at;
      const v = cam.replace('@', '').split(',').map(Number);
      let [eye, at] = [v.slice(0, 3), v.slice(3)];
      const to = (x, z) => [
        x0 + x * Math.cos(h0) - z * Math.sin(h0),
        z0 + x * Math.sin(h0) + z * Math.cos(h0),
      ];
      let [e, a] = [to(eye[0], eye[1]), to(at[0], at[1])];
      if (cam[0] === '@') {
        const c = app.filmCast(id)[v[0]];
        const w = h0 + (v[3] * Math.PI) / 180;
        a = [c.x, c.z];
        e = [c.x + Math.cos(w) * v[1], c.z + Math.sin(w) * v[1]];
        [eye, at] = [
          [0, 0, v[2]],
          [0, 0, 1],
        ];
      }
      app.closeUp(e[0], e[1], eye[2], a[0], a[1], at[2]);
    },
    [id, cam],
  );
const files = [];
for (const t of times) {
  await page.evaluate((t) => (window.__at = t), t);
  await page.waitForFunction(() => window.__there !== null && window.__at === null, null, { timeout: 120_000 }); // prettier-ignore
  for (const [k, cam] of cams.split('|').entries()) {
    await aim(cam);
    await page.waitForTimeout(files.length < 3 ? 1200 : 160);
    const file = `${out}/${String(t.toFixed(2)).padStart(5, '0')}-${k}.png`;
    await page.screenshot({ path: file });
    files.push(file);
  }
}
if (process.env.FALL) console.log(JSON.stringify(await page.evaluate(() => window.__praha.app.contacts())));
await contactSheet(browser, files, `${out}/_sheet.png`);
await browser.close();
