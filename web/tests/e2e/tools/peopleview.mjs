// People alone, without the city: their clothes and poses from any side, seconds per look. Heading 0 looks at their
// faces, 90 from their right, 180 from behind; pitch 80 from above;
// warmth 0 dresses for winter, 1 for summer.
//   node tests/e2e/tools/peopleview.mjs OUTDIR '[["name",["olwen","darkcoat"],heading,pitch,dist,shift,warmth],…]'
// Who: looks of render/street/film/dress.ts, one row each in ten poses; ["pride:50"] people of a gathering; ["ped"].
// ["ped","far"] or ["pride:50","far"]: the plainer model of those farther off (agents/people-batch.ts).
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { contactSheet } from './sheet.mjs';

const [out, json] = process.argv.slice(2);
if (!json) throw new Error('usage: node tests/e2e/tools/peopleview.mjs OUTDIR SHOTS');
mkdirSync(out, { recursive: true });
const entry = fileURLToPath(new URL('./peopleview/main.ts', import.meta.url));
const lib = { entry, formats: ['iife'], name: 'peopleview', fileName: () => 'peopleview.js' };
await build({ configFile: false, logLevel: 'error', publicDir: false, build: { outDir: `${out}/js`, emptyOutDir: true, lib } }); // prettier-ignore
const browser = await chromium.launch({
  channel: process.platform === 'win32' ? 'msedge' : undefined,
  args: ['--enable-gpu', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: 1400, height: 780 } });
page.on('pageerror', (e) => console.error('pageerror', e.message));
page.on('console', (m) => ['error', 'warning'].includes(m.type()) && console.error(m.text().slice(0, 900)));
await page.setContent('<body style="margin:0"></body>');
await page.addScriptTag({ path: `${out}/js/peopleview.js` });
const shots = [];
for (const s of JSON.parse(json)) {
  console.log(s[0], await page.evaluate((a) => window.show(a), s));
  await page.screenshot({ path: `${out}/${s[0]}.png` });
  shots.push(`${out}/${s[0]}.png`);
}
await contactSheet(browser, shots, `${out}/_sheet.png`);
await browser.close();
