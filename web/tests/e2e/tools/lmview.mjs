// Landmark models alone, without the city: seconds per look while a record is being written.
//   (pipeline) uv run pp.py landmarks --out FILE
//   (web)      node tests/e2e/tools/lmview.mjs OUTDIR FILE '[["name","landmark-id",heading,pitch,dist,e,n,up],…]'
// The heading is where the camera looks (0 = north, so 0 shows a south front); e, n, up shift the target (m).
import { chromium } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { contactSheet } from './sheet.mjs';

const [out, file, json] = process.argv.slice(2);
if (!json) throw new Error('usage: node tests/e2e/tools/lmview.mjs OUTDIR LANDMARKS.json SHOTS');
mkdirSync(out, { recursive: true });
const entry = fileURLToPath(new URL('./lmview/main.ts', import.meta.url));
const lib = { entry, formats: ['iife'], name: 'lmview', fileName: () => 'lmview.js' };
await build({
  configFile: false,
  logLevel: 'error',
  publicDir: false,
  build: { outDir: `${out}/js`, emptyOutDir: true, lib },
});
const browser = await chromium.launch({
  channel: process.platform === 'win32' ? 'msedge' : undefined,
  args: ['--enable-gpu', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: 960, height: 640 } });
page.on('pageerror', (e) => console.error('pageerror', e.message));
page.on('console', (m) => ['error', 'warning'].includes(m.type()) && console.error(m.text().slice(0, 400)));
await page.setContent('<body style="margin:0"></body>');
await page.addScriptTag({ path: `${out}/js/lmview.js` });
await page.evaluate((t) => void (window.file = JSON.parse(t)), readFileSync(file, 'utf8'));
const shots = [];
for (const s of JSON.parse(json)) {
  console.log(s[0], await page.evaluate((a) => window.show(window.file, a), s));
  await page.screenshot({ path: `${out}/${s[0]}.png` });
  shots.push(`${out}/${s[0]}.png`);
}
await contactSheet(browser, shots, `${out}/_sheet.png`);
await browser.close();
