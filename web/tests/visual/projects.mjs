// Construction projects (M8): each one as it stands today, half-way through its time-lapse, finished, and
// after Undo, plus a contact sheet. Usage (in web/, with a preview on BASE, default http://localhost:4173):
//   node tests/visual/projects.mjs <outdir> [project id part] [--dist 260] [--heading 40] [--pitch 32]
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { contactSheet } from '../e2e/tools/sheet.mjs';

const args = process.argv.slice(2);
const opt = (n, d) => (args.includes(`--${n}`) ? Number(args[args.indexOf(`--${n}`) + 1]) : d);
const [out, only = ''] = args.filter((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--'));
if (!out) {
  console.error('usage: node tests/visual/projects.mjs outdir [id part]');
  process.exit(1);
}
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  channel: process.platform === 'win32' ? 'msedge' : undefined,
  args: ['--enable-gpu', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: 960, height: 600 } });
page.on('pageerror', (e) => console.error('pageerror', e.message));
await page.goto(
  new URL('?pause=1&weather=clear&t=11:00&season=summer', process.env.BASE ?? 'http://localhost:4173/').href,
);
await page.waitForFunction(() => document.documentElement.dataset.ready === '1', null, { timeout: 180_000 });
await page.addStyleTag({ content: '.panel, footer, .toast-slot { display: none !important; }' });
const list = await page.evaluate(async () =>
  (await window.__praha.projects())
    .filter((p) => p.area === 'pilot')
    .map((p) => {
      const own = p.buildings.flatMap((b) => b.ring);
      const pts = own.length ? own : (p.site?.lots ?? []).flat();
      const xs = pts.filter((_, i) => i % 2 === 0);
      const zs = pts.filter((_, i) => i % 2 === 1);
      const mid = (v) => (Math.min(...v) + Math.max(...v)) / 2;
      return {
        id: p.id,
        x: xs.length ? mid(xs) : p.x,
        z: zs.length ? mid(zs) : p.z,
        houses: p.buildings.length,
      };
    }),
);
const idle = async () => {
  await page.waitForTimeout(900);
  await page.waitForFunction(() => window.__praha.idle(), null, { timeout: 120_000 }).catch(() => {});
  await page.waitForTimeout(1500);
};
const shots = [];
const shot = async (name) => {
  shots.push(`${out}/${name}.png`);
  await page.screenshot({ path: shots.at(-1) });
};
const set = (id, on) => page.evaluate(([i, o]) => window.__praha.setProject(i, o), [id, on]);
for (const p of list.filter((q) => q.id.includes(only))) {
  const view = [p.x, p.z, opt('dist', 260), opt('heading', 40), opt('pitch', 32), false];
  await page.evaluate((a) => window.__praha.look(...a), view);
  await idle();
  await shot(`${p.id}-1-today`);
  await set(p.id, true);
  if (p.houses) {
    await page.waitForTimeout(5000);
    await shot(`${p.id}-2-half`);
  }
  await page.waitForFunction(() => window.__praha.siteStats().busy === 0, null, { timeout: 60_000 });
  await idle();
  await shot(`${p.id}-3-finished`);
  await set(p.id, false);
  await page.waitForTimeout(5000);
  await idle();
  await shot(`${p.id}-4-undone`);
  console.log(`${p.id} at ${Math.round(p.x)}, ${Math.round(p.z)}`);
}
await contactSheet(browser, shots, `${out}/_sheet.png`);
await browser.close();
