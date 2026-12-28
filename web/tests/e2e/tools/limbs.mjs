// Dev check: arms, legs and what is held, in every pose of the people's shader (limbs/main.ts). Prints the worst of each.
//   node tests/e2e/tools/limbs.mjs
import { chromium } from '@playwright/test';
import { buildLimbs } from './limbs/build.mjs';

const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined });
const page = await browser.newPage();
await page.addScriptTag({ content: await buildLimbs() });
for (const q of (await page.evaluate(() => window.limbs())).slice(0, 40))
  console.log(q.what.padEnd(10), q.off.toFixed(3), `pose ${q.pose} style ${q.style} phase ${q.phase.toFixed(2)} at ${q.time.toFixed(1)}`); // prettier-ignore
await browser.close();
