// Dev check of the view through the camera of each film set (user 2026-12-28: it broke at the first touch): starts
// them one after another, presses everything there is, and tells where the camera went. Then a drag, and the way back.
// Needs a preview server on BASE. EVENTS=<file of `pp.py gatherings --films --out`>: these sets, without packing.
//   node tests/e2e/tools/filmcam.mjs ["part of an id …"] [picture.png]
import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';

const [ids = '', shot] = process.argv.slice(2);
const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, args: ['--enable-gpu', '--ignore-gpu-blocklist'] }); // prettier-ignore
const page = await (
  await browser.newContext({ viewport: { width: 1280, height: 720 }, hasTouch: true })
).newPage();
let errors = 0;
page.on('pageerror', (e) => (errors++, console.error('pageerror', e.message)));
if (process.env.EVENTS)
  await page.route('**/city_events.json*', (r) =>
    r.fulfill({ json: { version: 3, events: JSON.parse(readFileSync(process.env.EVENTS, 'utf8')) } }),
  );
await page.goto(new URL('?weather=clear&t=11:30&season=summer&tier=low&debug=1', process.env.BASE ?? 'http://localhost:4173/').href); // prettier-ignore
await page.waitForFunction(() => document.documentElement.dataset.ready === '1', null, { timeout: 180_000 });
await page.waitForFunction(() => window.__praha.app.streetEvents().length > 0, null, { timeout: 60_000 });
const defs = await page.evaluate(
  (parts) => window.__praha.app.streetEvents().filter((d) => d.scene?.at && parts.some((p) => d.id.includes(p))).map((d) => d.id), // prettier-ignore
  ids.split(' '),
);
const cam = () =>
  page.evaluate(() => {
    const { filmCam: f, interaction: i, state } = window.__praha.app;
    const s = state();
    return { x: s.x, y: s.y, z: s.z, h: s.heading, p: s.pitch, on: f.state.id, left: f.state.left, sel: i.selected()?.cast ?? null }; // prettier-ignore
  });
const off = (a, b) =>
  Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) + Math.abs(((a.h - b.h + 540) % 360) - 180) / 10 + Math.abs(a.p - b.p) / 10; // prettier-ignore
const cdp = await page.context().newCDPSession(page);
const touch = (type, ...pts) =>
  cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
let bad = 0;
for (const id of defs) {
  await page.evaluate((id) => {
    const a = window.__praha.app;
    a.agents.sim.post({ t: 'cityEvent', id, manual: true });
    a.filmView(id, false);
  }, id);
  const there = await page
    .waitForFunction((id) => window.__praha.app.filmCast(id).length > 4, id, { timeout: 25_000 })
    .then(() => true, () => false); // prettier-ignore
  await page.waitForTimeout(1500);
  const home = await cam();
  let worst = [0, ''];
  const say = async (what) => {
    if (process.env.V) console.log(what, JSON.stringify(await cam()));
    await page.waitForTimeout(120);
    const c = await cam();
    const m = c.on === id ? off(c, home) : 99;
    if (m > worst[0]) worst = [m, what];
  };
  const canvas = page.locator('#scene');
  await canvas.focus();
  for (const [x, y] of [[400, 300], [640, 360], [900, 650], [700, 90]]) { await page.mouse.click(x, y); await say(`click ${x},${y}`); } // prettier-ignore
  await page.mouse.dblclick(640, 500);
  await say('double click');
  await page.mouse.click(600, 400, { button: 'right' });
  await say('right click');
  for (const d of [-600, -600, 900, -300, 2000, 400]) { await page.mouse.wheel(0, d); await say(`wheel ${d}`); } // prettier-ignore
  await page.evaluate(() => window.__praha.app.interaction.select(null));
  const under = await page.evaluate(() => [[500, 300], [700, 400]].map(([x, y]) => document.elementFromPoint(x, y)?.className || document.elementFromPoint(x, y)?.id).join(' ')); // prettier-ignore
  if (under !== 'scene scene') console.log('under the fingers:', under);
  await touch('touchStart', [500, 300], [700, 400]);
  for (let k = 1; k < 8; k++) await touch('touchMove', [500 - 20 * k, 300], [700 + 20 * k, 400]);
  await touch('touchEnd');
  await say('pinch');
  for (const k of ['+', '-', '-', 'PageUp', 'PageDown', 'Enter', ' ', 'Tab', 'Home']) {
    await canvas.focus();
    await page.keyboard.press(k);
    await say(`key ${k}`);
  }
  for (let k = 0; k < 5; k++) await page.mouse.wheel(0, 3000);
  await page.waitForTimeout(900);
  // someone of the set, chosen through the picture
  const who = await page.evaluate(() => {
    const a = window.__praha.app;
    a.interaction.select(null);
    for (let y = 200; y < 700; y += 12)
      for (let x = 150; x < 850; x += 12) if (document.elementFromPoint(x, y)?.id === 'scene' && a.filmCam.near(x, y)) return [x, y]; // prettier-ignore
    return null;
  });
  let card = '-';
  if (who) {
    await page.mouse.move(...who);
    await page.mouse.click(...who);
    await say('person');
    card = (await cam()).sel ?? 'none';
  }
  if (shot) await page.screenshot({ path: shot.replace('.png', `-${defs.indexOf(id)}.png`) });
  await page.evaluate((id) => window.__praha.app.agents.sim.post({ t: 'cityEvent', id, take: true }), id);
  await page.waitForTimeout(400);
  await say('take again');
  // by hand: over to the free camera without a jump, and back
  await page.evaluate(() => window.__praha.app.interaction.select(null));
  await page.waitForTimeout(200);
  let was = await cam();
  let jump = 0;
  await page.mouse.move(300, 420);
  await page.mouse.down();
  for (let k = 1; k <= 10; k++) {
    await page.mouse.move(300 + 8 * k, 420 + 3 * k);
    const c = await cam();
    if (process.env.V) console.log('drag', JSON.stringify(c));
    jump = Math.max(jump, off(c, was));
    was = c;
  }
  await page.mouse.up();
  const free = await cam();
  await page.waitForTimeout(2500);
  const later = await cam();
  const way = page.getByTestId('film-cam-back').getByRole('button').first();
  if (!(await way.isVisible())) {
    bad++;
    console.log('BAD', id, 'no way back', JSON.stringify(free));
    if (shot) await page.screenshot({ path: shot.replace('.png', '-lost.png') });
    continue;
  }
  await way.click();
  await page.waitForTimeout(2600);
  const again = await cam();
  await page.evaluate(() => window.__praha.app.interaction.select(null));
  await page.keyboard.press('Escape');
  const out = await cam();
  const ok = worst[0] < 0.05 && free.left === id && !free.on && off(again, home) < 0.3 && !out.on && (!there || who); // prettier-ignore
  if (!ok) bad++;
  console.log(ok ? 'ok ' : 'BAD', id, `moved ${worst[0].toFixed(3)} (${worst[1]})`, `drag jump ${jump.toFixed(1)}`, `rose ${(later.y - free.y).toFixed(1)}`, `back off by ${off(again, home).toFixed(2)}`, `card ${card}`, there ? '' : 'NOBODY THERE'); // prettier-ignore
  await page.evaluate((id) => window.__praha.app.agents.sim.post({ t: 'cityEvent', id, end: true }), id);
}
console.log(`${defs.length} sets, ${bad} bad, ${errors} errors`);
await browser.close();
process.exit(bad || errors ? 1 : 0);
