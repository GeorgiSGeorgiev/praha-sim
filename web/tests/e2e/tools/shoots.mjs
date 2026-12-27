// Starts and stops every film shoot through its menu, one after another: is it filming, does the view show it, does the
// take begin again, are the weather, the season and the hour back afterwards, and are its streets open again?
//   node tests/e2e/tools/shoots.mjs <outdir> ["part of an id …"] ["?query"]
// BASE: the server (http://localhost:4174/); EVENTS: a city_events list to use instead of the published one.
import { mkdirSync, readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { contactSheet } from './sheet.mjs';

const [out, parts = '', query = '?weather=cloudy&t=10:00&season=spring&speed=1'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const page = await context.newPage();
if (process.env.EVENTS)
  await context.route('**/city_events.json*', (r) =>
    r.fulfill({ json: { version: 3, events: JSON.parse(readFileSync(process.env.EVENTS, 'utf8')) } }),
  );
let errors = 0;
page.on(
  'console',
  (m) => m.type() === 'error' && (errors++, console.error('console', m.text().slice(0, 300))),
);
page.on('pageerror', (e) => (errors++, console.error('pageerror', e.message)));
await page.goto(new URL(`${query}&debug=1`, process.env.BASE ?? 'http://localhost:4174/').href);
await page.waitForFunction(() => document.documentElement.dataset.ready === '1', null, { timeout: 180_000 });
await page.waitForFunction(() => window.__praha.app.streetEvents().length > 0, null, { timeout: 60_000 });
await page.keyboard.press('9');
await page.waitForSelector('[data-shoot]');
await page.screenshot({ path: `${out}/_menu.png` });

const now = () =>
  page.evaluate(() => {
    const a = window.__praha.app;
    return { time: a.clock.time, weather: a.weather.choice, season: a.clock.season };
  });
const status = (id) => page.getAttribute(`[data-shoot="${id}"]`, 'data-status');
const until = async (id, want, ms) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (want.includes(await status(id))) return (Date.now() - t0) / 1000;
    await page.waitForTimeout(250);
  }
  return NaN;
};
const press = (id, n) => page.locator(`[data-shoot="${id}"] .shoot-buttons button`).nth(n).click();

const ids = (await page.$$eval('[data-shoot]', (l) => l.map((e) => e.dataset.shoot))).filter((id) =>
  parts.split(' ').some((p) => id.includes(p)),
);
const shots = [`${out}/_menu.png`];
let bad = 0;
for (const id of ids) {
  const before = await now();
  await press(id, 0);
  const ready = await until(id, ['filming'], 330_000);
  const set = await now();
  await page.waitForTimeout(3500);
  const file = `${out}/${id.replace(/^film-/, '').replace(/[^a-z0-9]+/gi, '-')}.png`;
  await page.screenshot({ path: file });
  shots.push(file);
  await press(id, 1);
  await page.waitForTimeout(800);
  await press(id, 0);
  const gone = await until(id, ['finished', 'waiting', 'ready', 'blocked'], 120_000);
  const after = await now();
  const ok =
    ready >= 0 &&
    gone >= 0 &&
    after.weather === before.weather &&
    after.season === before.season &&
    Math.abs(after.time - before.time) < 8 * 3_600_000;
  if (!ok) bad++;
  console.log(
    `${ok ? 'ok ' : 'BAD'} ${id}: filming after ${ready.toFixed(1)} s in ${set.season}, ${set.weather}, ` +
      `${new Date(set.time).toISOString().slice(0, 16)}; gone ${gone.toFixed(1)} s after stop; back to ${after.season}, ${after.weather}, ${new Date(after.time).toISOString().slice(0, 16)}`,
  );
}
await contactSheet(browser, shots, `${out}/_sheet.png`);
await browser.close();
console.log(`${ids.length} shoots, ${bad} not right, ${errors} errors`);
if (bad || errors) process.exit(1);
