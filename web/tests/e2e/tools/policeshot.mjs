// Pictures of a police stop in the real city, stage by stage (police-stops.ts): sends wanted lorries through a place
// until one is stopped, then looks at it. Needs a preview server on BASE.
//   node tests/e2e/tools/policeshot.mjs <outdir> [x,z] [most seconds]
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const [out, at = '283.8,-640.7', most = '240'] = process.argv.slice(2);
const [x, z] = at.split(',').map(Number);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, args: ['--enable-gpu', '--ignore-gpu-blocklist'] }); // prettier-ignore
const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
page.on('pageerror', (e) => console.error('pageerror', e.message));
await page.goto(new URL('?weather=clear&t=11:00&season=summer&debug=1', process.env.BASE ?? 'http://localhost:4173/').href); // prettier-ignore
await page.waitForFunction(() => document.documentElement.dataset.ready === '1', null, { timeout: 180_000 });
await page.evaluate(([x, z]) => window.__praha.look(x, z, 200, 0, 50), [x, z]);
await page.waitForTimeout(15_000);
let stage = -1;
let k = 0;
await page.evaluate(() => window.__praha.setSpeed(4));
const until = Date.now() + Number(most) * 1000;
while (Date.now() < until && stage < 3) {
  const s = await page.evaluate(() => window.__praha.simQuery('scenes'));
  const row = (s ?? []).find((q) => q[1] === 2 && q[8] < 4);
  const one = row && { x: row[2], z: row[3], stage: row[8] };
  if (!one && k++ % 12 === 0 && k < 100)
    await page.evaluate(([x, z]) => window.__praha.spawn(71, x + Math.random() * 60, z, true), [x, z]);
  else if (one && one.stage !== stage && one.stage >= 1) {
    stage = one.stage;
    await page.evaluate(() => window.__praha.setSpeed(1));
    await page.waitForTimeout(stage === 2 ? 14_000 : 1500);
    await page.evaluate(([x, z]) => window.__praha.look(x, z, 22, 40, 30), [one.x, one.z]);
    await page.waitForTimeout(3500);
    await page.screenshot({ path: `${out}/stop-${stage}.png` });
    console.log('stage', stage, one.x, one.z);
  }
  await page.waitForTimeout(1000);
}
await browser.close();
