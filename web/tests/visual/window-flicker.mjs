// Do windows flicker while the camera moves? Freezes the world and moves the camera by exact fractions of
// a pixel, so whatever changes more than the movement explains is flicker. Per view, three numbers:
//   micro  24 frames turning 1/50 px in all, far too little to see: pixels per million that change by more
//          than 10 of 255 all the same (a stable picture has next to none; `still` is the resting camera)
//   pan    a turn of 0.3 px per frame: how much 4 x 4 px blocks go up and down again from frame to frame
//          (mean second difference, of 255), and the 99.9th percentile
//   zoom   the same for moving 0.15 % nearer per frame
// Usage (in web/, with a preview on BASE): node tests/visual/window-flicker.mjs [--only id] [--gpu fast|soft]
//   [--ref] adds the same at 3 x 3 samples per pixel: the floor a perfect filter would reach
//   [--map dir] writes a picture per view: the scene, and in red where the pan makes it restless
//   [--run 'code'] runs code in the page before each view (a = the app), to try what a change does
//   [--micro-only] only the first number (the quick check)
//   [--max-micro N] exits with 1 when a view is above N (the automatic check)
import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';

const arg = (n, d) => {
  const i = process.argv.indexOf(`--${n}`);
  return i < 0 ? d : (process.argv[i + 1] ?? true);
};
// x, z, distance, heading, pitch, hour
const VIEWS = [
  ['old-town-night', -100, 0, 450, 40, 30, 22],
  ['old-town-day', -100, 0, 450, 40, 30, 14],
  ['wenceslas-near-night', 482, 727, 150, 135, 22, 22],
  ['wenceslas-near-day', 482, 727, 150, 135, 22, 14],
  ['mid-night', 300, 300, 1100, 200, 18, 22],
  ['mid-day', 300, 300, 1100, 200, 18, 14],
  ['castle-night', -900, 0, 1100, 290, 12, 22],
  ['far-night', 0, 300, 2600, 150, 20, 22],
  ['far-day', 0, 300, 2600, 150, 20, 14],
];
const only = arg('only', '');
const gpu = arg('gpu', '');
const args =
  gpu === 'soft'
    ? ['--enable-unsafe-swiftshader', '--use-angle=swiftshader']
    : ['--enable-gpu', '--ignore-gpu-blocklist', ...(gpu === 'fast' ? ['--force_high_performance_gpu'] : [])];
const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, args });
const page = await browser.newPage({ viewport: { width: 1200, height: 675 } });
page.on('pageerror', (e) => console.error('pageerror', e.message));
const query = `?debug=1&pause=1&weather=clear&tier=medium${arg('query', '') ? `&${arg('query', '')}` : ''}`;
await page.goto(new URL(query, process.env.BASE ?? 'http://localhost:4173/').href);
await page.waitForFunction(() => window.__praha?.ready?.(), null, { timeout: 180_000 });
await page.evaluate(() => {
  const a = window.__praha.app;
  const cam = a.rig.camera;
  const gl = a.renderer.getContext();
  const frame = () => new Promise((f) => (window.__next = f));
  a.onFrame(() => {
    const f = window.__next;
    window.__next = null;
    f?.(grab());
  });
  let buf = new Uint8Array(0);
  /** Luminance of the frame just drawn, `ss` x `ss` device pixels averaged to one. */
  const grab = () => {
    const [w, h] = [gl.drawingBufferWidth, gl.drawingBufferHeight];
    if (buf.length !== w * h * 4) buf = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, buf);
    const ss = window.__ss ?? 1;
    const [W, H] = [Math.floor(w / ss), Math.floor(h / ss)];
    const out = new Float32Array(W * H);
    for (let y = 0; y < H * ss; y++)
      for (let x = 0; x < W * ss; x++) {
        const k = (y * w + x) * 4;
        out[Math.floor(y / ss) * W + Math.floor(x / ss)] +=
          (0.3 * buf[k] + 0.59 * buf[k + 1] + 0.11 * buf[k + 2]) / (ss * ss);
      }
    return { W, H, l: out };
  };
  /** n frames with the camera at pose(i) (turn in px, share of the way forward); calls each(frame, i). */
  window.__run = async (n, pose, each) => {
    const p0 = cam.position.clone();
    const q0 = cam.quaternion.clone();
    const dir = a.rig.controls.target.clone().sub(p0);
    const px = (2 * Math.tan((cam.fov * Math.PI) / 360)) / 675;
    for (let i = 0; i < n; i++) {
      const [turn, fwd] = pose(i);
      cam.position.copy(p0).addScaledVector(dir, fwd);
      cam.quaternion.copy(q0);
      cam.rotateY(-turn * px);
      cam.updateMatrixWorld();
      each(await frame(), i);
    }
    cam.position.copy(p0);
    cam.quaternion.copy(q0);
    cam.updateMatrixWorld();
  };
  /** Pixels that move by more than 10 of 255 over the run. */
  window.__range = async (n, pose) => {
    let lo, hi;
    await window.__run(n, pose, ({ l }) => {
      lo ??= Float32Array.from(l);
      hi ??= Float32Array.from(l);
      for (let k = 0; k < l.length; k++) {
        if (l[k] < lo[k]) lo[k] = l[k];
        if (l[k] > hi[k]) hi[k] = l[k];
      }
    });
    return hi.map((v, k) => (v - lo[k] > 10 ? 1 : 0));
  };
  window.__wobble = async (n, pose, still) => {
    const h = [];
    const bins = new Uint32Array(10240); // of 0.1: no list of a million numbers to sort
    let [s, count] = [0, 0];
    const heat = (window.__heat = new Float32Array(300 * 168));
    await window.__run(n, pose, ({ W, H, l }, i) => {
      const [w4, h4] = [W >> 2, H >> 2];
      const b = new Float32Array(w4 * h4);
      for (let y = 0; y < h4 * 4; y++)
        for (let x = 0; x < w4 * 4; x++) b[(y >> 2) * w4 + (x >> 2)] += l[y * W + x] / 16;
      h[i % 3] = b;
      if (i < 4) return;
      const [a0, a1] = [h[(i + 1) % 3], h[(i + 2) % 3]];
      for (let k = 0; k < b.length; k++) {
        if (still[k]) continue;
        const v = Math.abs(a0[k] - 2 * a1[k] + b[k]);
        s += v;
        if (k < heat.length) heat[k] += v;
        count++;
        bins[Math.min(Math.floor(v * 10), bins.length - 1)]++;
      }
    });
    let [k, left] = [bins.length - 1, count * 0.001];
    while (k > 0 && (left -= bins[k]) > 0) k--;
    return [+(s / count).toFixed(3), k / 10];
  };
});
const mapDir = arg('map', '');
if (mapDir) mkdirSync(mapDir, { recursive: true });
/** The view beside itself with the restless blocks in red (heat bottom row first). */
async function writeMap(id, heat) {
  const shot = `data:image/png;base64,${(await page.screenshot()).toString('base64')}`;
  const p = await browser.newPage({ viewport: { width: 1200, height: 1350 } });
  await p.setContent(
    `<body style="margin:0"><img src="${shot}" style="display:block"><canvas width=300 height=168 style="width:1200px;height:672px;image-rendering:pixelated">`,
  );
  await p.evaluate((h) => {
    const g = document.querySelector('canvas').getContext('2d');
    const im = g.createImageData(300, 168);
    h.forEach((v, k) => {
      const o = ((167 - Math.floor(k / 300)) * 300 + (k % 300)) * 4;
      im.data.set([v, v > 200 ? 160 : 0, 0, 255], o);
    });
    g.putImageData(im, 0, 0);
  }, heat);
  await p.screenshot({ path: `${mapDir}/${id}.png` });
  await p.close();
}
const max = Number(arg('max-micro', Infinity));
let bad = 0;
for (const [id, x, z, d, h, p, hour] of VIEWS) {
  if (only && !id.includes(only)) continue;
  const ref = process.argv.includes('--ref');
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
  if (arg('run', '')) await page.evaluate((c) => new Function('a', c)(window.__praha.app), arg('run', ''));
  const r = await page.evaluate(
    async ([ref, map, quick]) => {
      const a = window.__praha.app;
      a.rig.eyeMode = true; // (the rig keeps its hands off the camera)
      const still = await window.__range(24, () => [0, 0]);
      const micro = await window.__range(24, (i) => [(i * 0.02) / 23, 0]);
      let [n, zero] = [0, 0];
      micro.forEach((v, k) => {
        zero += still[k];
        if (v && !still[k]) n++;
      });
      if (quick) {
        a.rig.eyeMode = false;
        return {
          micro: Math.round((n / micro.length) * 1e6),
          still: Math.round((zero / micro.length) * 1e6),
        };
      }
      // blocks with anything that moves by itself (trees, water) do not count
      const [W, H] = [1200, 675];
      const w4 = W >> 2;
      const moving = new Uint8Array(w4 * (H >> 2));
      still.forEach((v, k) => {
        const [bx, by] = [(k % W) >> 2, Math.floor(k / W) >> 2];
        if (v && by < H >> 2) moving[by * w4 + bx] = 1;
      });
      const out = {
        micro: Math.round((n / micro.length) * 1e6),
        still: Math.round((zero / micro.length) * 1e6),
        pan: await window.__wobble(34, (i) => [i * 0.3, 0], moving),
        heat: map && [...window.__heat].map((v) => Math.min(255, Math.round(v))),
        zoom: await window.__wobble(34, (i) => [0, i * 0.0015], moving),
      };
      if (ref) {
        window.__ss = 3;
        a.renderer.setPixelRatio(3);
        out.panRef = await window.__wobble(34, (i) => [i * 0.3, 0], moving);
        out.zoomRef = await window.__wobble(34, (i) => [0, i * 0.0015], moving);
        window.__ss = 1;
        a.renderer.setPixelRatio(1);
      }
      a.rig.eyeMode = false;
      return out;
    },
    [ref, !!mapDir, process.argv.includes('--micro-only')],
  );
  if (mapDir) await writeMap(id, r.heat);
  delete r.heat;
  if (r.micro > max) bad++;
  console.log(JSON.stringify({ id, ...r }));
}
if (bad)
  console.error(`${bad} views flicker: more than ${max} pixels per million change under a turn of 1/50 px`);
await browser.close();
process.exit(bad ? 1 : 0);
