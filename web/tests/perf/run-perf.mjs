// Performance benchmark (perf-check skill): fixed viewpoints × tiers, real GPU, Edge on Windows.
// Usage (in web/, after `npm run build`): npm run perf [-- --tiers medium,low --throttle 4 --shots]
//   --throttle N  CPU slow-down via CDP (a rough stand-in for weaker laptops; the GPU is not throttled)
//   --shots       also save a screenshot per viewpoint to bench-shots/<id>.png (outside test-results, which Playwright clears)
//   --headless    no window (frame-time percentiles are unreliable headless); --only <id> one viewpoint
//   --viewpoints <file.json>  another viewpoint list (same format); --out <dir> screenshot folder (default bench-shots)
//   --measure <ms> frame-time sample length per viewpoint (default 5000; use 500 for screenshot-only runs)
//   --size WxH    viewport size (default 1920x1080); a fill-rate A/B
//   --scen fire|flood  a fire at each viewpoint, or a 100-year flood, runs at 1x while measuring
//   --gpu fast    the PC's faster graphics card (default: the one the browser takes, here the integrated one)
//   --novsync     frames do not wait for the screen: small savings show (else means stick to steps of 13 – 17 ms)
//   --base <url>  use a preview that is already running (serves the current dist) instead of starting one
// Writes test-results/perf/<timestamp>.json and prints the markdown table from the skill.
import '../tools/slot-hold.mjs';
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const arg = (name, def) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? def : (process.argv[i + 1] ?? true);
};
const tiers = String(arg('tiers', 'medium')).split(',');
const throttle = Number(arg('throttle', 1));
const shots = process.argv.includes('--shots');
const query = String(arg('query', '')); // extra URL parameters, e.g. --query facade=0
// Headed by default on Windows: headless rAF pacing is irregular, so its p95 is meaningless.
// A window opens for a few minutes. --headless forces headless (frame times then only indicative).
const headed =
  process.argv.includes('--headed') || (process.platform === 'win32' && !process.argv.includes('--headless'));
const scen = arg('scen', null);
const only = arg('only', null);
const PORT = 4174;
// --base <url>: measure an already running preview of the current build (Vite starts only one
// preview per project, so a second one cannot start while another session's preview runs)
const external = arg('base', null);
const BASE = external ? String(external).replace(/\/?$/, '/') : `http://127.0.0.1:${PORT}/`;
const MEASURE_MS = Number(arg('measure', 5000));
const [VW, VH] = String(arg('size', '1920x1080')).split('x').map(Number); // --size WxH viewport (fill-rate A/B)
const SHOTS_DIR = String(arg('out', 'bench-shots'));
const vpFile = arg('viewpoints', null);
const { viewpoints } = JSON.parse(
  readFileSync(vpFile ? String(vpFile) : new URL('./viewpoints.json', import.meta.url), 'utf8'),
);

const server = external
  ? null
  : spawn('npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'], {
      shell: true,
      stdio: 'ignore',
    });
const stop = () => {
  if (!server) return;
  if (process.platform === 'win32')
    spawn('taskkill', ['/pid', String(server.pid), '/T', '/F'], { shell: true });
  else server.kill();
};
let up = false;
for (let i = 0; i < 120 && !up; i++) {
  try {
    up = (await fetch(BASE)).ok;
  } catch {
    await new Promise((r) => setTimeout(r, 500));
  }
}
if (!up) {
  stop();
  throw new Error(`preview server did not start on ${BASE} (is port ${PORT} taken? run npm run build first)`);
}

const browser = await chromium.launch({
  channel: process.platform === 'win32' ? 'msedge' : undefined,
  headless: !headed,
  args: [
    '--ignore-gpu-blocklist',
    ...(arg('gpu', '') === 'fast' ? ['--force_high_performance_gpu'] : []),
    ...(process.argv.includes('--novsync') ? ['--disable-gpu-vsync', '--disable-frame-rate-limit'] : []),
    '--disable-renderer-backgrounding',
    '--disable-background-timer-throttling',
    '--disable-features=CalculateNativeWinOcclusion',
  ],
});
const results = [];
try {
  for (const tier of tiers) {
    const ctx = await browser.newContext({ viewport: { width: VW, height: VH }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    let bytes = 0;
    page.on('response', async (r) => {
      const len = Number(r.headers()['content-length'] ?? 0);
      if (len) bytes += len;
      else {
        try {
          bytes += (await r.body()).length;
        } catch {
          /* redirects or aborted */
        }
      }
    });
    if (throttle > 1) {
      const cdp = await ctx.newCDPSession(page);
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: throttle });
    }
    await page.goto(
      `${BASE}?tier=${tier}&pause=1${query.includes('weather=') ? '' : '&weather=clear'}${query ? `&${query}` : ''}`,
    );
    await page.waitForFunction(() => window.__praha?.ready?.(), null, { timeout: 180_000 });
    const initialBytes = bytes;
    const gpu = await page.evaluate(() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      const ext = gl?.getExtension('WEBGL_debug_renderer_info');
      return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'unknown';
    });
    for (const vp of viewpoints) {
      if (only && vp.id !== only) continue;
      const placed = await page.evaluate(async (v) => {
        const p = window.__praha;
        const [h, m] = v.t.split(':').map(Number);
        if (v.season) p.setSeason(v.season);
        p.setTimeOfDay(h + m / 60);
        if (v.at) {
          p.look(v.at[0], v.at[1], v.distance, v.heading, v.pitch);
          return true;
        }
        if (!v.place) {
          const s = p.state();
          p.look(s.x, s.z - 2000, v.distance, v.heading, v.pitch);
          return true;
        }
        const e = await p.find(v.place, v.kind);
        if (!e) return false;
        p.look(e.x, e.z, v.distance, v.heading, v.pitch);
        return true;
      }, vp);
      if (scen)
        await page.evaluate((k) => {
          const p = window.__praha;
          p.setSpeed(1);
          const at = p.target();
          if (k === 'fire') p.fire({ x: at.x, z: at.z, repairS: 60 });
          else p.flood({ q: 4020 });
        }, scen);
      if (!placed) {
        results.push({ id: vp.id, tier, skipped: 'place not in the search index' });
        continue;
      }
      await page.waitForTimeout(400);
      await page.waitForFunction(() => window.__praha.idle(), null, { timeout: 120_000 });
      await page.waitForTimeout(scen ? 15_000 : 1500); // (a scenario gets going: units, water, smoke)
      const m = await page.evaluate(
        (ms) =>
          new Promise((resolve) => {
            const d = [];
            let last = performance.now();
            const t0 = last;
            const step = (now) => {
              d.push(now - last);
              last = now;
              if (now - t0 < ms) requestAnimationFrame(step);
              else {
                d.sort((a, b) => a - b);
                const s = window.__praha.stats();
                const sim = window.__praha.sim().stats;
                const total = d.reduce((a, b) => a + b, 0);
                resolve({
                  mean: total / d.length,
                  p50: d[Math.floor(d.length * 0.5)],
                  p95: d[Math.floor(d.length * 0.95)],
                  frames: d.length,
                  calls: s.calls,
                  tris: s.triangles,
                  byLod: s.tiles.byLod,
                  heapMB: performance.memory ? performance.memory.usedJSHeapSize / 1048576 : null,
                  simMs: sim ? sim.tickMs : null,
                  simMax: sim ? sim.tickMsMax : null,
                  agents: sim ? sim.agents : null,
                  // ms per sim system (and traffic's phases) when the slowest views need a breakdown
                  sys: sim?.systems
                    ? Object.fromEntries(
                        Object.entries(sim.systems).map(([k, v]) => [
                          k,
                          Object.fromEntries(
                            Object.entries(v).filter(([n, x]) => /^ms/.test(n) && typeof x === 'number'),
                          ),
                        ]),
                      )
                    : null,
                });
              }
            };
            requestAnimationFrame(step);
          }),
        MEASURE_MS,
      );
      if (shots) {
        mkdirSync(SHOTS_DIR, { recursive: true });
        await page.screenshot({ path: `${SHOTS_DIR}/${vp.id}.png` });
      }
      results.push({ id: vp.id, tier, ...m });
    }
    results.push({ id: '_session', tier, gpu, throttle, initialMB: initialBytes / 1048576, errors });
    await ctx.close();
  }
} finally {
  await browser.close();
  stop();
}

mkdirSync('test-results/perf', { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
writeFileSync(`test-results/perf/${stamp}.json`, JSON.stringify(results, null, 2));
const f = (v, d = 1) => (v === null || v === undefined ? '–' : Number(v).toFixed(d));
console.log(
  '| viewpoint | tier | p95 ms | mean ms | draws | tris | lod0/1/2 | heap MB | sim ms (max) | agents |',
);
console.log('|---|---|---|---|---|---|---|---|---|---|');
for (const r of results) {
  if (r.id === '_session') continue;
  if (r.skipped) console.log(`| ${r.id} | ${r.tier} | skipped: ${r.skipped} |||||| `);
  else
    console.log(
      `| ${r.id} | ${r.tier} | ${f(r.p95)} | ${f(r.mean)} | ${r.calls} | ${(r.tris / 1e6).toFixed(2)} M | ${r.byLod.join('/')} | ${f(r.heapMB, 0)} | ${f(r.simMs, 2)} (${f(r.simMax, 1)}) | ${r.agents ?? '–'} |`,
    );
}
const slow = results.filter((r) => r.id !== '_session' && !r.skipped && r.sys && r.simMs > 6);
if (slow.length) console.log('\nsim ms by system (views over 6 ms):');
for (const r of slow) {
  const parts = Object.entries(r.sys).flatMap(([k, v]) =>
    Object.entries(v).map(([n, x]) => `${n === 'ms' ? k : `${k}.${n.slice(2)}`} ${f(x, 2)}`),
  );
  console.log(`  ${r.id}: ${parts.join(', ')}`);
}
for (const s of results.filter((r) => r.id === '_session')) {
  console.log(
    `\n${s.tier}: GPU ${s.gpu}; CPU throttle ${s.throttle}×; initial download ${f(s.initialMB)} MB; page errors ${s.errors.length}`,
  );
}
