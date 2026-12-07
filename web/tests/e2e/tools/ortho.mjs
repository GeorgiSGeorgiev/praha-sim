// Dev helper: the real place next to the scene. Fetches the ČÚZK orthophoto (WMS, open data,
// © ČÚZK; for local checks only, never shipped) of square spots, north up, and puts each beside the
// scene shot of the same name in a contact sheet, so a wall line, a terraced roof or a road edge can be
// compared with reality (user 2026-12-07: "use real images to validate").
// Usage (in web/):
//   node tests/e2e/tools/look.mjs <outdir> '[["name", x, z, dist, 0, 85], …]'   (top-down scene shots)
//   node tests/e2e/tools/ortho.mjs <outdir> '[["name", x, z, half], …]'
// Writes <name>_ortho.png (2·half metres across) and _ortho_sheet.png (scene | orthophoto per row).
import { chromium } from '@playwright/test';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { contactSheet } from './sheet.mjs';

const WMS = 'https://ags.cuzk.cz/arcgis1/services/ORTOFOTO/MapServer/WMSServer';
const LAT0 = 50.0875; // keep in step with src/core/coords.ts ORIGIN
const LON0 = 14.4212;
// GRS80 radii at the origin: metres per degree of latitude and of longitude (a few km: < 1 m off)
const A = 6378137;
const E2 = 0.0066943800229;
const s = Math.sin((LAT0 * Math.PI) / 180);
const M = (A * (1 - E2)) / Math.pow(1 - E2 * s * s, 1.5);
const N = A / Math.sqrt(1 - E2 * s * s);
const M_PER_DEG_LAT = (M * Math.PI) / 180;
const M_PER_DEG_LON = (N * Math.cos((LAT0 * Math.PI) / 180) * Math.PI) / 180;

const [out, json] = process.argv.slice(2);
if (!out || !json) {
  console.error(`usage: node tests/e2e/tools/ortho.mjs outdir '[["name",x,z,half],…]'`);
  process.exit(1);
}
mkdirSync(out, { recursive: true });
const pairs = [];
for (const [name, x, z, half] of JSON.parse(json)) {
  const lat = (dz) => LAT0 + -(z + dz) / M_PER_DEG_LAT; // scene z = −north
  const lon = (dx) => LON0 + (x + dx) / M_PER_DEG_LON;
  const bbox = [lat(half), lon(-half), lat(-half), lon(half)].map((v) => v.toFixed(6)).join(',');
  const url = `${WMS}?SERVICE=WMS&REQUEST=GetMap&VERSION=1.3.0&LAYERS=0&STYLES=&CRS=EPSG:4326&BBOX=${bbox}&WIDTH=640&HEIGHT=640&FORMAT=image/png`;
  const res = await fetch(url, { headers: { 'User-Agent': 'praha-sim-dev' } });
  if (!res.ok || !(res.headers.get('content-type') ?? '').includes('image')) {
    console.error(`${name}: orthophoto request failed (${res.status})`);
    continue;
  }
  const file = join(out, `${name}_ortho.png`);
  writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  const scene = join(out, `${name}.png`);
  if (existsSync(scene)) pairs.push(scene);
  pairs.push(file);
}
if (pairs.length) {
  const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined });
  await contactSheet(browser, pairs, join(out, '_ortho_sheet.png'), 2);
  await browser.close();
}
console.log(`${pairs.length} images and _ortho_sheet.png in ${out}`);
