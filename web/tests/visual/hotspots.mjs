// Visual check of known trouble spots (run after every fix that changes what is drawn).
// Shoots close views and writes contact sheets of 12 shots each, to look at before reporting.
//
// Usage (in web/, with `npm run preview` on BASE, default http://localhost:4173):
//   node tests/visual/hotspots.mjs <outdir> [--set spots,landmarks,portals] [--only text1,text2]
// - spots: tests/visual/hotspots.json (places the user reported)
// - landmarks: every landmark model in data/landmarks.json, two headings each
// - portals: every tunnel portal in data/portals.json (front view, from above, and from eye height
//   12 m in front: the middle of that shot must be black, no ground or wall showing in the opening;
//   brighter ones are listed and the exit code is 1)
// - markers: every curiosity and street-art marker (all marked found first; clears your own progress
//   only in this test browser profile)
// GPU=0 uses SwiftShader (slow); the default is the real GPU.
import '../tools/slot-hold.mjs';
import { chromium } from '@playwright/test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { contactSheet } from '../e2e/tools/sheet.mjs';

const args = process.argv.slice(2);
const out = args[0];
if (!out) {
  console.error(
    'usage: node tests/visual/hotspots.mjs <outdir> [--set spots,landmarks,portals] [--only text]',
  );
  process.exit(1);
}
const opt = (k, d) => {
  const i = args.indexOf(`--${k}`);
  return i >= 0 ? args[i + 1] : d;
};
const sets = String(opt('set', 'spots')).split(',');
const only = opt('only', '');
const base = process.env.BASE ?? 'http://localhost:4173/';
mkdirSync(out, { recursive: true });

const gpu =
  process.env.GPU === '0'
    ? ['--enable-unsafe-swiftshader', '--use-angle=swiftshader']
    : ['--enable-gpu', '--ignore-gpu-blocklist'];
const browser = await chromium.launch({
  channel: process.platform === 'win32' ? 'msedge' : undefined,
  args: gpu,
});
const page = await browser.newPage({ viewport: { width: 960, height: 640 } });
page.on('pageerror', (e) => console.error('pageerror', e.message));
const url = new URL('?pause=1&weather=clear&t=11:00&season=summer', base).href;
await page.goto(url);
await page.waitForFunction(() => document.documentElement.dataset.ready === '1', null, { timeout: 180_000 });
// markers set: mark every hidden place as found (so its marker is drawn), then reload
let hidden = [];
if (sets.includes('markers')) {
  hidden = await page.evaluate(async () => {
    const recs = await window.__praha.hidden();
    localStorage.setItem(
      'found.curiosities',
      JSON.stringify(recs.filter((x) => x.type === 'curiosity').map((x) => x.id)),
    );
    localStorage.setItem(
      'found.streetArt',
      JSON.stringify(recs.filter((x) => x.type === 'street_art').map((x) => x.id)),
    );
    return recs;
  });
  await page.goto(url);
  await page.waitForFunction(() => document.documentElement.dataset.ready === '1', null, {
    timeout: 180_000,
  });
}
await page.addStyleTag({ content: '.panel, footer, .toast-slot { display: none !important; }' });

const views = [];
if (sets.includes('spots')) {
  const j = JSON.parse(readFileSync(new URL('./hotspots.json', import.meta.url), 'utf8'));
  for (const s of j.spots) views.push(s);
}
if (sets.includes('landmarks')) {
  const lm = await page.evaluate(() => fetch('data/landmarks.json').then((r) => r.json()));
  for (const l of lm.landmarks) {
    const d = Math.max(55, Math.min(260, (l.height ?? 30) * 2.4));
    views.push({ name: `lm-${l.id}-a`, x: l.x, z: l.z, d, h: 200, p: 32 });
    views.push({ name: `lm-${l.id}-b`, x: l.x, z: l.z, d, h: 20, p: 48 });
  }
}
if (sets.includes('portals')) {
  const pf = await page
    .evaluate(() => fetch('data/portals.json').then((r) => (r.ok ? r.json() : { portals: [] })))
    .catch(() => ({ portals: [] }));
  pf.portals.forEach((p, i) => {
    // looking into the portal from the approach: the camera heading is the tunnel direction
    const h = ((Math.atan2(p.dx, -p.dz) * 180) / Math.PI + 360) % 360;
    views.push({ name: `portal-${String(i).padStart(2, '0')}-front`, x: p.x, z: p.z, d: 45, h, p: 18 });
    if (p.y !== null)
      views.push({
        name: `portal-${String(i).padStart(2, '0')}-inside`,
        x: p.x - p.dx * 12,
        z: p.z - p.dz * 12,
        eyeH: Math.min(3, (p.crown - p.y) * 0.45),
        base: p.y, // the mouth's level: a rising approach does not hide the opening
        h,
        p: 0,
        dark: true,
      });
    views.push({
      name: `portal-${String(i).padStart(2, '0')}-above`,
      x: p.x,
      z: p.z,
      d: 70,
      h: h + 90,
      p: 50,
    });
  });
}

for (const m of hidden) views.push({ name: `marker-${m.id}`, x: m.x, z: m.z, d: 90, h: 200, p: 40 });

const DARK_MAX = 40; // an opening seen from the approach is darker than this
const dark = [];
const shots = [];
for (const v of views) {
  if (only && !only.split(',').some((o) => v.name.includes(o))) continue;
  if (v.eyeH !== undefined) {
    await page.evaluate((a) => window.__praha.look(a[0], a[1], 60, a[3], 30, false), [v.x, v.z, 0, v.h]);
    await page.waitForFunction(() => window.__praha.idle(), null, { timeout: 120_000 }).catch(() => {});
    await page.evaluate((a) => window.__praha.eye(...a), [v.x, v.z, v.eyeH, v.h, v.p, v.base]);
  } else await page.evaluate((a) => window.__praha.look(...a), [v.x, v.z, v.d, v.h, v.p]);
  await page.waitForTimeout(600);
  await page.waitForFunction(() => window.__praha.idle(), null, { timeout: 120_000 }).catch(() => {});
  await page.waitForTimeout(900);
  const file = `${out}/${v.name}.png`;
  await page.screenshot({ path: file });
  shots.push(file);
  if (v.dark) {
    // mean brightness (0-255) of a 24 px square in the middle: the opening
    const png = await page.screenshot({ clip: { x: 468, y: 308, width: 24, height: 24 } });
    const lum = await page.evaluate(async (b64) => {
      const img = new Image();
      img.src = `data:image/png;base64,${b64}`;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      const g = c.getContext('2d');
      g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, c.width, c.height).data;
      let sum = 0;
      for (let k = 0; k < d.length; k += 4) sum += 0.2126 * d[k] + 0.7152 * d[k + 1] + 0.0722 * d[k + 2];
      return sum / (d.length / 4);
    }, png.toString('base64'));
    const ok = lum <= DARK_MAX;
    dark.push(`${v.name} brightness ${lum.toFixed(0)}${ok ? '' : ' NOT BLACK'}`);
    if (!ok) process.exitCode = 1;
  }
}

// contact sheets, 12 shots each (3 x 4), captions in the corner
for (let s = 0; s * 12 < shots.length; s++) {
  const part = shots.slice(s * 12, s * 12 + 12);
  await contactSheet(browser, part, `${out}/_sheet-${String(s + 1).padStart(2, '0')}.png`);
}
writeFileSync(`${out}/_list.txt`, shots.join('\n'));
if (dark.length) {
  writeFileSync(`${out}/_dark.txt`, dark.join('\n'));
  console.log(dark.filter((l) => l.endsWith('NOT BLACK')).join('\n') || 'every opening is black');
}
console.log(`${shots.length} shots, ${Math.ceil(shots.length / 12)} sheets in ${out}`);
await browser.close();
