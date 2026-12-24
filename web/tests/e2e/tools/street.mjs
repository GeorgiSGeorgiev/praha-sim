// Dev helper: a street-level photo of the real place beside the scene seen from the same spot.
// Photos come from Panoramax (api.panoramax.xyz: open street-level imagery, CC BY-SA 4.0, no key;
// for local checks only, never shipped or committed). For each point it asks for photos looking at it,
// takes the nearest one (or the one closest to a wanted heading), downloads its medium size, and
// renders the scene from the photo's position and compass heading at eye height. With no Panoramax
// photo it falls back to the nearest Wikimedia Commons photo (no heading: the scene looks at the point
// from the photo's position). Attribution (author, licence, link) goes to _street.json.
// Usage (in web/, with the dev server or `npm run preview` on BASE):
//   node tests/e2e/tools/street.mjs <outdir> '[["name", x, z], ["name2", x, z, heading], …]'
// Writes <name>.png (scene), <name>_photo.jpg, _street_sheet.png (scene | photo per row), _street.json.
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { contactSheet } from './sheet.mjs';

const LAT0 = 50.0875; // keep in step with src/core/coords.ts ORIGIN (as ortho.mjs)
const LON0 = 14.4212;
const A = 6378137;
const E2 = 0.0066943800229;
const s0 = Math.sin((LAT0 * Math.PI) / 180);
const M_PER_DEG_LAT = (((A * (1 - E2)) / Math.pow(1 - E2 * s0 * s0, 1.5)) * Math.PI) / 180;
const M_PER_DEG_LON = ((A / Math.sqrt(1 - E2 * s0 * s0)) * Math.cos((LAT0 * Math.PI) / 180) * Math.PI) / 180;
const toLatLon = (x, z) => ({ lat: LAT0 - z / M_PER_DEG_LAT, lon: LON0 + x / M_PER_DEG_LON });
const toScene = (lat, lon) => ({ x: (lon - LON0) * M_PER_DEG_LON, z: -(lat - LAT0) * M_PER_DEG_LAT });
const UA = { 'User-Agent': 'praha-sim-dev (non-commercial model of Prague; local checks)' };
const EYE_M = 1.7;
const PITCH = 2; // degrees down (window.__praha.eye: the camera at eye height over the photo's position)

const [out, json] = process.argv.slice(2);
if (!out || !json) {
  console.error(`usage: node tests/e2e/tools/street.mjs outdir '[["name",x,z,heading?],…]'`);
  process.exit(1);
}
mkdirSync(out, { recursive: true });

const angle = (a, b) => Math.abs(((a - b + 540) % 360) - 180);

async function panoramax(lat, lon, heading) {
  const url =
    `https://api.panoramax.xyz/api/search?place_position=${lon},${lat}` +
    `&place_distance=0-60&place_fov_tolerance=60&limit=20`;
  const res = await fetch(url, { headers: UA });
  if (!res.ok) return null;
  const feats = (await res.json()).features ?? [];
  let best = null;
  let score = Infinity;
  for (const f of feats) {
    const [plon, plat] = f.geometry.coordinates;
    const p = toScene(plat, plon);
    const q = toScene(lat, lon);
    const d = Math.hypot(p.x - q.x, p.z - q.z);
    const az = f.properties['view:azimuth'];
    const sc = heading == null ? d : d + angle(az, heading) / 3;
    if (sc < score && f.assets?.sd?.href) {
      score = sc;
      best = {
        source: 'Panoramax',
        id: f.id,
        x: p.x,
        z: p.z,
        heading: az,
        image: f.assets.sd.href,
        taken: f.properties.datetime,
        licence: f.properties.license,
        author: (f.providers ?? []).map((v) => v.name).join(', '),
        link: `https://api.panoramax.xyz/#focus=pic&pic=${f.id}`,
      };
    }
  }
  return best;
}

async function commons(lat, lon) {
  const api = 'https://commons.wikimedia.org/w/api.php';
  const geo = await fetch(
    `${api}?action=query&list=geosearch&gscoord=${lat}|${lon}&gsradius=100&gsnamespace=6&gslimit=5&format=json`,
    { headers: UA },
  );
  if (!geo.ok) return null;
  const hit = ((await geo.json()).query?.geosearch ?? [])[0];
  if (!hit) return null;
  const info = await fetch(
    `${api}?action=query&titles=${encodeURIComponent(hit.title)}&prop=imageinfo&iiprop=url|extmetadata&iiurlwidth=1024&format=json`,
    { headers: UA },
  );
  const page = Object.values((await info.json()).query?.pages ?? {})[0];
  const ii = page?.imageinfo?.[0];
  if (!ii) return null;
  const meta = ii.extmetadata ?? {};
  const p = toScene(hit.lat, hit.lon);
  const q = toScene(lat, lon);
  return {
    source: 'Wikimedia Commons',
    id: hit.title,
    x: p.x,
    z: p.z,
    heading: ((Math.atan2(q.x - p.x, -(q.z - p.z)) * 180) / Math.PI + 360) % 360,
    image: ii.thumburl ?? ii.url,
    taken: meta.DateTimeOriginal?.value ?? '',
    licence: meta.LicenseShortName?.value ?? '',
    author: (meta.Artist?.value ?? '').replace(/<[^>]+>/g, ''),
    link: ii.descriptionurl,
  };
}

const found = [];
for (const [name, x, z, heading] of JSON.parse(json)) {
  const { lat, lon } = toLatLon(x, z);
  const photo = (await panoramax(lat, lon, heading)) ?? (await commons(lat, lon));
  if (!photo) {
    console.error(`${name}: no photo near ${x}, ${z}`);
    continue;
  }
  const res = await fetch(photo.image, { headers: UA });
  if (!res.ok) {
    console.error(`${name}: photo download failed (${res.status})`);
    continue;
  }
  writeFileSync(join(out, `${name}_photo.jpg`), Buffer.from(await res.arrayBuffer()));
  found.push({ name, ...photo, x: Math.round(photo.x * 10) / 10, z: Math.round(photo.z * 10) / 10 });
}
writeFileSync(join(out, '_street.json'), JSON.stringify(found, null, 2));

const base = process.env.BASE ?? 'http://localhost:4173/';
const browser = await chromium.launch({
  channel: process.platform === 'win32' ? 'msedge' : undefined,
  args: ['--enable-gpu', '--ignore-gpu-blocklist'],
});
const page = await (await browser.newContext({ viewport: { width: 960, height: 720 } })).newPage();
page.on('pageerror', (e) => console.error('pageerror', e.message));
await page.goto(new URL('?pause=1&weather=clear&t=11:00&season=summer', base).href);
await page.waitForFunction(() => document.documentElement.dataset.ready === '1', null, { timeout: 180_000 });
await page.addStyleTag({ content: '.panel, footer, .toast-slot { display: none !important; }' });
const pairs = [];
for (const f of found) {
  await page.evaluate((a) => window.__praha.eye(...a), [f.x, f.z, EYE_M, f.heading, PITCH]);
  await page.waitForTimeout(600);
  await page.waitForFunction(() => window.__praha.idle(), null, { timeout: 120_000 }).catch(() => {});
  await page.waitForTimeout(1500);
  const shot = join(out, `${f.name}.png`);
  await page.screenshot({ path: shot });
  pairs.push(shot, join(out, `${f.name}_photo.jpg`));
}
if (pairs.length) await contactSheet(browser, pairs, join(out, '_street_sheet.png'), 2);
await browser.close();
console.log(`${found.length} photo pairs and _street_sheet.png in ${out} (attribution in _street.json)`);
