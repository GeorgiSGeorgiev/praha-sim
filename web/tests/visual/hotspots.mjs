// Visual check of known trouble spots (run after every fix that changes what is drawn).
// Shoots close views and writes contact sheets of 12 shots each, to look at before reporting.
//
// Usage (in web/, with `npm run preview` on BASE, default http://localhost:4173):
//   node tests/visual/hotspots.mjs <outdir> [--set spots,landmarks,portals] [--only text1,text2]
// - spots: tests/visual/hotspots.json (places the user reported)
// - landmarks: every landmark model in data/landmarks.json, two headings each
// - portals: every tunnel portal in data/portals.json (front view, then from above)
// - markers: every curiosity and street-art marker (all marked found first; clears your own progress
//   only in this test browser profile)
// GPU=0 uses SwiftShader (slow); the default is the real GPU.
import { chromium } from '@playwright/test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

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
const url = new URL('?pause=1&t=11:00&season=summer', base).href;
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

const shots = [];
for (const v of views) {
  if (only && !only.split(',').some((o) => v.name.includes(o))) continue;
  await page.evaluate((a) => window.__praha.look(...a), [v.x, v.z, v.d, v.h, v.p]);
  await page.waitForTimeout(600);
  await page.waitForFunction(() => window.__praha.idle(), null, { timeout: 120_000 }).catch(() => {});
  await page.waitForTimeout(900);
  const file = `${out}/${v.name}.png`;
  await page.screenshot({ path: file });
  shots.push(file);
}

// contact sheets, 12 shots each (3 x 4), captions in the corner
for (let s = 0; s * 12 < shots.length; s++) {
  const part = shots.slice(s * 12, s * 12 + 12);
  const cells = part
    .map((f) => {
      const b64 = readFileSync(f).toString('base64');
      return `<figure><img src="data:image/png;base64,${b64}"><figcaption>${f.split(/[\\/]/).pop()}</figcaption></figure>`;
    })
    .join('');
  const sheet = await browser.newPage({ viewport: { width: 1440, height: 400 } });
  await sheet.setContent(
    `<style>body{margin:0;display:grid;grid-template-columns:repeat(3,480px);font:12px sans-serif}figure{margin:0;position:relative}img{width:480px;display:block}figcaption{position:absolute;top:0;left:0;background:#000;color:#fff;padding:1px 4px}</style>${cells}`,
  );
  await sheet.screenshot({ path: `${out}/_sheet-${String(s + 1).padStart(2, '0')}.png`, fullPage: true });
  await sheet.close();
}
writeFileSync(`${out}/_list.txt`, shots.join('\n'));
console.log(`${shots.length} shots, ${Math.ceil(shots.length / 12)} sheets in ${out}`);
await browser.close();
