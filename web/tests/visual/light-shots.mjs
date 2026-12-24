// Comparison pictures of the light: two fixed cameras × four days × four moments of the sun.
// Usage (in web/, with a preview on BASE, default http://localhost:4173):
//   node tests/visual/light-shots.mjs <outdir> [--cams street,skyline] [--days 3-21,6-21,10-21,12-21]
//     [--moments morning,noon,golden,dusk] [--query fx=-bloom] [--times times.json]
// Writes one PNG per picture and a sheet per camera (rows: days, columns: moments), and times.json with
// the game times; --times reuses one, for a build that has no `moment` helper yet.
import { chromium } from '@playwright/test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { contactSheet } from '../e2e/tools/sheet.mjs';

const arg = (n, d) => {
  const i = process.argv.indexOf(`--${n}`);
  return i < 0 ? d : process.argv[i + 1];
};
const out = process.argv[2];
/** Street: Old Town Square at eye height, towards the Town Hall in the west. Skyline: over the
 * Old Town towards the Castle and the river. */
const CAMS = {
  street: (p) => p.eye(-80, -22, 1.7, 95, -3),
  /** The same square towards the Týn church: faces the evening sun. */
  facades: (p) => p.eye(-38, 8, 1.7, 72, -7),
  skyline: (p) => p.look(-620, 60, 900, 262, 9),
};
const cams = arg('cams', Object.keys(CAMS).join()).split(',');
const days = arg('days', '3-21,6-21,10-21,12-21').split(',');
const moments = arg('moments', 'morning,noon,golden,dusk').split(',');
const known = arg('times', null);
const times = known ? JSON.parse(readFileSync(known, 'utf8')) : {};
const eyes = JSON.parse(arg('eyes', 'null')); // {"name": [x, z, eyeH, heading, pitch]} instead of CAMS
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  channel: process.platform === 'win32' ? 'msedge' : undefined,
  args: ['--enable-gpu', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: 1200, height: 675 } });
page.on('pageerror', (e) => console.error('pageerror', e.message));
page.on('console', (m) => {
  if (m.type() === 'error') console.error('console', m.text().slice(0, 1500));
});
const base = process.env.BASE ?? 'http://localhost:4173/';
await page.goto(new URL(`?debug=1&pause=1&weather=clear&tier=medium&${arg('query', '')}`, base).href);
await page.waitForFunction(() => window.__praha?.ready?.(), null, { timeout: 180_000 });
await page.addStyleTag({ content: '#ui { display: none !important; }' });
for (const cam of eyes ? Object.keys(eyes) : cams) {
  if (eyes) await page.evaluate((a) => window.__praha.eye(...a), eyes[cam]);
  else await page.evaluate(`(${CAMS[cam]})(window.__praha)`);
  await page.waitForTimeout(800);
  await page.waitForFunction(() => window.__praha.idle(), null, { timeout: 120_000 });
  const shots = [];
  for (const day of days)
    for (const m of moments) {
      const id = `${day}-${m}`;
      const t = await page.evaluate(
        ([d, at, epoch]) => {
          const p = window.__praha;
          if (p.moment) return p.moment(2026, ...d.split('-').map(Number), at).time;
          p.app.clock.time = epoch;
          p.app.skipTime(0);
          return epoch;
        },
        [day, m, times[id] ?? 0],
      );
      times[id] = t;
      await page.waitForTimeout(900);
      const file = `${out}/${cam}-${id}.png`;
      await page.screenshot({ path: file });
      shots.push(file);
    }
  await contactSheet(browser, shots, `${out}/_${cam}.png`, moments.length);
}
writeFileSync(`${out}/times.json`, JSON.stringify(times));
await browser.close();
console.log(`${out}: ${cams.length} cameras × ${days.length} days × ${moments.length} moments`);
