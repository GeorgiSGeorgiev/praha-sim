// Do shadows glide with the sun, or move on in steps? Freezes the world and the camera and moves the clock on by the
// same small time every frame; the picture should then change by about the same little every frame. Per view and speed:
//   step   brightness that changes from one frame to the next, summed over the picture (per 1000 pixels, of 255):
//          the middle frame and the largest of all. Shadows that jump have a largest far above the middle one.
//   jumps  share of the whole change that comes in frames of more than three times the mean (0 % glides)
// Usage (in web/, with a preview on BASE): node tests/visual/shadow-glide.mjs [--gpu fast|soft] [--frames 240]
//   [--max-jumps N] exits with 1 when a view is above N %
import { chromium } from '@playwright/test';

const arg = (n, d) => {
  const i = process.argv.indexOf(`--${n}`);
  return i < 0 ? d : (process.argv[i + 1] ?? true);
};
// x, z, distance, heading, pitch, hour
const VIEWS = [
  ['old-town', -100, 0, 450, 40, 35, 14.5],
  ['wenceslas-near', 482, 727, 150, 135, 30, 11],
  ['far', 0, 300, 2600, 150, 30, 14.5],
];
// game milliseconds per frame of 1/60 s: 1× (a day in 24 minutes), and real time
const SPEEDS = [
  ['1x', 1000],
  ['real time', 1000 / 60],
];
const gpu = arg('gpu', '');
const args =
  gpu === 'soft'
    ? ['--enable-unsafe-swiftshader', '--use-angle=swiftshader']
    : ['--enable-gpu', '--ignore-gpu-blocklist', ...(gpu === 'fast' ? ['--force_high_performance_gpu'] : [])];
const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, args });
/** A fresh page for every view (one page for all ran out of memory). */
async function open() {
  const page = await browser.newPage({ viewport: { width: 1200, height: 675 } });
  page.on('pageerror', (e) => console.error('pageerror', e.message));
  page.on('console', (m) => m.type() === 'error' && console.error('console', m.text().slice(0, 400)));
  await page.goto(
    new URL('?debug=1&pause=1&weather=clear&tier=medium', process.env.BASE ?? 'http://localhost:4173/').href,
  );
  await page.waitForFunction(() => window.__praha?.ready?.(), null, { timeout: 180_000 });
  return page;
}
const max = Number(arg('max-jumps', Infinity));
let bad = 0;
for (const [id, x, z, d, h, p, hour] of VIEWS)
  for (const [speed, ms] of SPEEDS) {
    const page = await open();
    await page.evaluate(
      ([x, z, d, h, p, hour]) => {
        const q = window.__praha;
        q.setTimeOfDay(hour);
        q.look(x, z, d, h, p);
      },
      [x, z, d, h, p, hour],
    );
    await page.waitForTimeout(800);
    await page.waitForFunction(() => window.__praha.idle(), null, { timeout: 120_000 });
    await page.waitForTimeout(2500);
    const r = await page.evaluate(
      async ([ms, frames]) => {
        const a = window.__praha.app;
        const gl = a.renderer.getContext();
        const [w, h] = [gl.drawingBufferWidth, gl.drawingBufferHeight];
        const bufs = [new Uint8Array(w * h * 4), new Uint8Array(w * h * 4)];
        let next = null;
        if (!window.__hooked) {
          window.__hooked = true;
          a.onFrame(() => window.__each?.());
        }
        window.__each = () => {
          const f = next;
          next = null;
          f?.();
        };
        const frame = () => new Promise((f) => (next = f));
        const read = (b) => gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, b);
        // what moves by itself (trees, water) does not count
        const moves = new Uint8Array(w * h);
        await frame();
        read(bufs[0]);
        for (let i = 0; i < 12; i++) {
          await frame();
          read(bufs[1]);
          for (let k = 0; k < moves.length; k++)
            if (Math.abs(bufs[0][k * 4 + 1] - bufs[1][k * 4 + 1]) > 1) moves[k] = 1;
        }
        const steps = [];
        const renders = a.stats().shadowRenders;
        for (let i = 0; i < frames; i++) {
          a.clock.time += ms;
          await frame();
          const [cur, old] = [bufs[i & 1], bufs[1 - (i & 1)]];
          read(cur);
          let s = 0;
          if (i > 60)
            for (let k = 0; k < moves.length; k++)
              if (!moves[k]) s += Math.abs(cur[k * 4 + 1] - old[k * 4 + 1]);
          if (i > 60) steps.push((s / moves.length) * 1000);
        }
        const sum = steps.reduce((p, v) => p + v, 0);
        const over = steps.filter((v) => v > (3 * sum) / steps.length).reduce((p, v) => p + v, 0);
        const sorted = [...steps].sort((p, q) => p - q);
        return {
          step: [+sorted[sorted.length >> 1].toFixed(1), +sorted.at(-1).toFixed(1)],
          jumps: Math.round((100 * over) / Math.max(sum, 1e-9)),
          mapsDrawn: a.stats().shadowRenders - renders,
        };
      },
      [ms, Number(arg('frames', 240)) * (speed === '1x' ? 1 : 3)],
    );
    await page.close();
    if (r.jumps > max) bad++;
    console.log(JSON.stringify({ id, speed, ...r }));
  }
if (bad)
  console.error(`in ${bad} views shadows jump: more than ${max} % of the change comes in single frames`);
await browser.close();
process.exit(bad ? 1 : 0);
