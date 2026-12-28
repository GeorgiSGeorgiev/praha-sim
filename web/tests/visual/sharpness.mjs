// Is the picture sharp while the camera flies? Moves the camera as a flyover does (21 m/s and a slow turn, 30 pictures a
// second), then compares the last picture with the same view drawn with 3 x 3 samples a pixel. Per view, with the
// smoothing over time (render/steady.ts) and without:
//   sharp  how strong the edges are against that picture's: 1 the same, less is blurred, more is jagged
//   off    mean difference from it, of 255
// Usage (in web/, with a preview on BASE): node tests/visual/sharpness.mjs [--only id] [--min 0.9]
//   [--run 'code'] runs code in the page first (a = the app), to try what a change does (several, parted by ;; one after the other); [--quick] skips `without`
import { chromium } from '@playwright/test';

const arg = (n, d) => {
  const i = process.argv.indexOf(`--${n}`);
  return i < 0 ? d : (process.argv[i + 1] ?? true);
};
// x, z, distance, heading, pitch, forward and sideways (m/s), turn (degrees/s)
const VIEWS = [
  ['along-river', -500, 300, 320, 20, 18, 21, 0, 3],
  ['roofs', 100, 100, 260, 130, 24, 21, 0, -4],
  ['round-square', 0, 0, 200, 60, 26, 0, 14, 5],
  ['at-rest', 100, 100, 260, 130, 24, 0, 0, 0],
  ['far', -900, 0, 1100, 290, 14, 21, 0, 2],
];
const min = Number(arg('min', 0));
const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, args: ['--enable-gpu', '--ignore-gpu-blocklist'] }); // prettier-ignore
const page = await browser.newPage({ viewport: { width: 1200, height: 675 } });
page.on('pageerror', (e) => console.error('pageerror', e.message));
await page.goto(new URL(`?debug=1&pause=1&weather=clear&tier=medium&t=14:00&season=summer&${arg('query', '')}`, process.env.BASE ?? 'http://localhost:4173/').href); // prettier-ignore
await page.waitForFunction(() => window.__praha?.ready?.(), null, { timeout: 180_000 });
await page.evaluate(() => {
  const a = window.__praha.app;
  const cam = a.rig.camera;
  const gl = a.renderer.getContext();
  const grab = (ss) => {
    const [w, h] = [gl.drawingBufferWidth, gl.drawingBufferHeight];
    const buf = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, buf);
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
  let want = null;
  a.onFrame(() => {
    const f = want;
    want = null;
    f?.();
  });
  const frame = () => new Promise((f) => (want = f));
  const edges = ({ W, H, l }) => {
    let s = 0;
    for (let y = 1; y < H - 1; y++)
      for (let x = 1; x < W - 1; x++) {
        const k = y * W + x;
        s += Math.hypot(l[k + 1] - l[k - 1], l[k + W] - l[k - W]);
      }
    return s / (W * H);
  };
  window.__sharp = async (fwd, side, turn, on) => {
    a.rig.eyeMode = true;
    const [p0, q0] = [cam.position.clone(), cam.quaternion.clone()];
    const d = a.rig.controls.target.clone().sub(p0).setY(0).normalize();
    const pose = (t) => {
      cam.position.copy(p0);
      cam.position.x += (d.x * fwd - d.z * side) * t;
      cam.position.z += (d.z * fwd + d.x * side) * t;
      cam.quaternion.copy(q0);
      cam.rotateY((turn * t * Math.PI) / 180);
      cam.updateMatrixWorld();
    };
    a.setEffect('steady', on);
    for (let i = 0; i <= 40; i++) {
      pose(i / 30);
      await frame();
    }
    const got = grab(1);
    a.setEffect('steady', false);
    a.renderer.setPixelRatio(3);
    await frame();
    await frame();
    const ref = grab(3);
    a.renderer.setPixelRatio(1);
    a.setEffect('steady', true);
    cam.position.copy(p0);
    cam.quaternion.copy(q0);
    cam.updateMatrixWorld();
    a.rig.eyeMode = false;
    await frame();
    let off = 0;
    for (let k = 0; k < got.l.length; k++) off += Math.abs(got.l[k] - ref.l[k]);
    return { sharp: +(edges(got) / edges(ref)).toFixed(3), off: +(off / got.l.length).toFixed(2) };
  };
});
let bad = 0;
for (const [id, x, z, dist, h, p, fwd, side, turn] of VIEWS) {
  if (!id.includes(arg('only', ''))) continue;
  await page.evaluate((v) => window.__praha.look(...v), [x, z, dist, h, p]);
  await page.waitForTimeout(800);
  await page.waitForFunction(() => window.__praha.idle(), null, { timeout: 60_000 });
  await page.waitForTimeout(2000);
  for (const run of String(arg('run', '')).split(';;')) {
    await page.evaluate((c) => new Function('a', c)(window.__praha.app), run);
    const on = await page.evaluate((v) => window.__sharp(...v), [fwd, side, turn, true]);
    if (on.sharp < min) bad++;
    console.log(JSON.stringify({ id, run: run || undefined, ...on }));
  }
  if (process.argv.includes('--quick')) continue;
  console.log(JSON.stringify({ id, without: await page.evaluate((v) => window.__sharp(...v), [fwd, side, turn, false]) })); // prettier-ignore
}
await browser.close();
if (bad) console.error(`${bad} views are blurred: edges under ${min} of a perfect picture's`);
process.exit(bad ? 1 : 0);
