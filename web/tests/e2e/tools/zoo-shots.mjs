// Dev helper: the exhibits of the zoo as visitors see them. For each enclosure id: from a place on the path where one
// looks in (`eye`), from above (`top`) and near one of its animals (`near`), with one contact sheet.
// Usage (in web/, a preview on BASE): node tests/e2e/tools/zoo-shots.mjs <outdir> "gobi,lachtani" ["?query"] ["eye,top,near"]
// `card`: the panel that a click on one of its animals opens.
// `all` for every enclosure with animals; WARM=20 lets the zoo live for so many seconds before each picture.
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { contactSheet } from './sheet.mjs';

const [out, list, query = '?weather=clear&t=11:00&season=summer', kinds = 'eye,top,near'] =
  process.argv.slice(2);
mkdirSync(out, { recursive: true });
const base = process.env.BASE ?? 'http://localhost:4173/';
const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, args: ['--enable-gpu', '--ignore-gpu-blocklist'] }); // prettier-ignore
const page = await (await browser.newContext({ viewport: { width: 800, height: 520 } })).newPage();
page.on('pageerror', (e) => console.error('pageerror', e.message));
page.on('console', (m) => m.type() === 'error' && console.error('console', m.text().slice(0, 300)));
await page.goto(new URL(query, base).href);
await page.waitForFunction(() => document.documentElement.dataset.ready === '1', null, { timeout: 60_000 });
const hidden = await page.addStyleTag({
  content: '.panel, footer, .toast-slot { display: none !important; }',
});
const zoo = await (await fetch(new URL('data/zoo.json', base))).json();
const ids =
  list === 'all' ? zoo.enclosures.filter((e) => e.animals.length).map((e) => e.id) : list.split(',');
const shots = [];
// (the zoo is only read once somebody comes near it)
await page.evaluate(() => window.__praha.look(-1130, -3400, 300, 0, 50));
await page.waitForFunction(() => window.__praha.zooStats().ready, null, { timeout: 60_000 }).catch(() => console.error('the zoo did not come')); // prettier-ignore
const take = async (name) => {
  await page.waitForTimeout(300);
  await page.waitForFunction(() => window.__praha.idle() && window.__praha.zooStats().idle, null, { timeout: 30_000 }).catch(() => console.error('not idle', name)); // prettier-ignore
  await page.waitForTimeout(1000 + 1000 * Number(process.env.WARM ?? 0));
  const path = `${out}/${name}.png`;
  await page.screenshot({ path });
  shots.push(path);
};
const deg = (rad) => (rad * 180) / Math.PI + 90; // (heading of the data: from east to south)
for (const id of ids) {
  const e = zoo.enclosures.find((q) => q.id === id);
  if (!e) {
    console.error('no enclosure', id);
    continue;
  }
  let [x, z, r] = [0, 0, 0];
  for (let i = 0; i < e.ring.length; i += 2)
    [x, z] = [x + (2 * e.ring[i]) / e.ring.length, z + (2 * e.ring[i + 1]) / e.ring.length];
  for (let i = 0; i < e.ring.length; i += 2) r = Math.max(r, Math.hypot(e.ring[i] - x, e.ring[i + 1] - z));
  for (const w of kinds.includes('eye') && e.look.length ? (process.env.AT ?? '0.5').split(',') : []) {
    // (AT=0.2,0.7: which of its viewpoints, as a share of them; a little behind the visitors, or the fence is cut off)
    const [lx, lz, a] = e.look[Math.floor(e.look.length * Number(w) * 0.999)];
    await page.evaluate(
      (q) => window.__praha.eye(...q),
      [lx - 2.5 * Math.cos(a), lz - 2.5 * Math.sin(a), 1.7, deg(a), -5],
    );
    await take(`${id}-eye${w === '0.5' ? '' : w}`);
  }
  if (kinds.includes('top')) {
    await page.evaluate((q) => window.__praha.look(...q), [x, z, 2.1 * r + 12, 20, 48]);
    await take(`${id}-top`);
  }
  if (kinds.includes('near')) {
    const a = await page.evaluate((q) => window.__praha.zooAnimal(q), id);
    if (!a) console.error('nobody out in', id);
    else {
      console.log(
        id,
        JSON.stringify(a),
        'ground',
        await page.evaluate((q) => window.__praha.ground(...q), [a.x, a.z]),
      );
      // from the front and a little to its side, at the height of its back
      // (SIDE: rad off its nose, several with commas; its picture is named after it)
      for (const off of (process.env.SIDE ?? '0.9').split(',').map(Number)) {
        const [d, side] = [Math.max(3.2, 2.1 * a.size + 1.2), a.heading + off]; // (nearer than 2 m nothing is drawn)
        await page.evaluate(
          (q) => window.__praha.eye(...q),
          [a.x + d * Math.cos(side), a.z + d * Math.sin(side), 0.5 * a.size + 0.35, deg(side) + 180, -8, a.y],
        );
        await take(`${id}-near${off === 0.9 ? '' : off}`);
      }
    }
  }
  if (kinds.includes('card')) {
    const a = await page.evaluate((q) => window.__praha.zooAnimal(q), id);
    if (!a) console.error('nobody out in', id);
    else {
      await page.evaluate((q) => window.__praha.look(...q), [a.x, a.z, 14, 0, 40]);
      await page.waitForFunction(() => window.__praha.idle(), null, { timeout: 60_000 });
      await page.waitForTimeout(1500);
      await hidden.evaluate((s) => (s.sheet.disabled = true));
      const name = page.getByTestId('zoo-name');
      for (const dy of [-20, 0, -45, 20]) {
        await page.mouse.click(400, 260 + dy);
        await page.waitForTimeout(800);
        if (await name.isVisible()) break;
      }
      if (!(await name.isVisible())) console.error('no card for', id);
      await take(`${id}-card`);
      await page.keyboard.press('Escape');
      await hidden.evaluate((s) => (s.sheet.disabled = false));
    }
  }
}
await contactSheet(browser, shots, `${out}/_sheet.png`);
console.log(`${shots.length} shots`, JSON.stringify(await page.evaluate(() => window.__praha.zooStats())));
await browser.close();
