// Does anything jump while time runs? Plays the sunset at 1x, 4x and 16x from a still camera and compares
// each frame with the last one (a 160 x 90 copy): the mean change, and the largest change of the mean
// brightness, which is what an eye notices as a flash.
// Usage (in web/, with a preview on BASE): node tests/visual/light-flicker.mjs [--from golden|dusk|morning]
import { chromium } from '@playwright/test';

const i = process.argv.indexOf('--from');
const from = i < 0 ? 'golden' : process.argv[i + 1];
const browser = await chromium.launch({
  channel: process.platform === 'win32' ? 'msedge' : undefined,
  args: ['--enable-gpu', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: 1200, height: 675 } });
page.on('pageerror', (e) => console.error('pageerror', e.message));
await page.goto(
  new URL('?debug=1&pause=1&weather=clear&tier=medium', process.env.BASE ?? 'http://localhost:4173/').href,
);
await page.waitForFunction(() => window.__praha?.ready?.(), null, { timeout: 180_000 });
await page.evaluate(() => window.__praha.look(-300, 60, 700, 262, 25));
await page.waitForTimeout(800);
await page.waitForFunction(() => window.__praha.idle(), null, { timeout: 120_000 });
for (const speed of [1, 4, 16]) {
  const r = await page.evaluate(
    async ([sp, at]) => {
      const p = window.__praha;
      const a = p.app;
      p.moment(2026, 3, 21, at);
      a.setSpeed(sp);
      await new Promise((f) => setTimeout(f, 1000));
      const c = document.createElement('canvas');
      c.width = 160;
      c.height = 90;
      const g = c.getContext('2d', { willReadFrequently: true });
      const src = document.getElementById('scene');
      let last = null;
      let mean = 0;
      const [diffs, flashes] = [[], []];
      const el0 = a.sun().altitudeDeg;
      let on = true;
      a.onFrame(() => {
        if (!on) return;
        g.drawImage(src, 0, 0, 160, 90);
        const d = g.getImageData(0, 0, 160, 90).data;
        let sum = 0;
        let diff = 0;
        for (let k = 0; k < d.length; k += 4) {
          const l = 0.3 * d[k] + 0.59 * d[k + 1] + 0.11 * d[k + 2];
          sum += l;
          if (last) diff += Math.abs(l - last[k >> 2]);
          (last ??= new Float32Array(14400))[k >> 2] = l;
        }
        sum /= 14400;
        if (diffs.push(diff / 14400) > 1) flashes.push(Math.abs(sum - mean));
        mean = sum;
      });
      await new Promise((f) => setTimeout(f, 7000));
      on = false;
      const s = a.stats();
      a.setSpeed(0);
      const q = (v, f) => +[...v].sort((x, y) => x - y)[Math.floor((v.length - 1) * f)].toFixed(3);
      return {
        speed: `${sp}x`,
        sun: `${el0.toFixed(1)} -> ${a.sun().altitudeDeg.toFixed(1)} deg`,
        frames: diffs.length,
        'pixel change p50/p95/max (of 255)': [
          q(diffs.slice(1), 0.5),
          q(diffs.slice(1), 0.95),
          q(diffs.slice(1), 1),
        ].join(' / '),
        'brightness step max': q(flashes, 1),
        'frame ms p95': +s.frameMsP95.toFixed(1),
      };
    },
    [speed, from],
  );
  console.log(JSON.stringify(r));
}
await browser.close();
