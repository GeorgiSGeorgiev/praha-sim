// What a first visit downloads, counted where the files are given out: the requests of the workers (streets,
// timetable, people) do not show in the page's own list. Limit: 10 MB until the city can be used.
//   node tests/e2e/tools/visit.mjs [dist] [query] [seconds after it is ready]
import '../../tools/slot-hold.mjs';
import { createReadStream, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { chromium } from '@playwright/test';

const root = resolve(process.argv[2] ?? 'dist');
const query = process.argv[3] ?? '';
const after = Number(process.argv[4] ?? 5);
const LIMIT_MB = 10;
const TYPE = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
};
/** What the web host packs on its way (GitHub Pages does so with text). */
const TEXT = new Set(['.html', '.js', '.css', '.json', '.svg']);

const got = [];
const server = createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const file = normalize(join(root, path === '/' ? 'index.html' : path));
  const ext = extname(file);
  try {
    if (!file.startsWith(root)) throw new Error('outside');
    const { size } = statSync(file);
    // (GitHub Pages lets the browser keep every file for ten minutes: who asks twice loads it once)
    const head = { 'content-type': TYPE[ext] ?? 'application/octet-stream', 'cache-control': 'max-age=600' };
    if (TEXT.has(ext)) {
      const packed = gzipSync(readFileSync(file));
      got.push([path, packed.length, Date.now()]);
      res.writeHead(200, { ...head, 'content-encoding': 'gzip', 'content-length': packed.length });
      res.end(packed);
    } else {
      got.push([path, size, Date.now()]);
      res.writeHead(200, { ...head, 'content-length': size });
      createReadStream(file).pipe(res);
    }
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${server.address().port}/`;

const browser = await chromium.launch({
  channel: process.platform === 'win32' ? 'msedge' : undefined,
  args: ['--enable-gpu', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
// (the moment itself: what is fetched right after it does not count)
await page.addInitScript(() => {
  new MutationObserver(
    () => document.documentElement.dataset.ready && (window.__readyAt ??= Date.now()),
  ).observe(document, {
    subtree: true,
    attributes: true,
    attributeFilter: ['data-ready'],
  });
});
const t0 = Date.now();
await page.goto(`${base}?tier=medium&weather=clear${query ? `&${query}` : ''}`);
await page.waitForFunction(() => window.__praha?.ready?.(), null, { timeout: 180_000 });
await page.waitForFunction(() => window.__readyAt, null, { timeout: 5_000 });
const ready = await page.evaluate(() => window.__readyAt);
await page.waitForTimeout(after * 1000);
await browser.close();
server.close();

const kind = (p) =>
  p.replace(/^\//, '').replace(/^data\/(tiles|squares|attrs|near|gardens)\/.*/, 'data/$1/…');
const by = new Map(); // kind → bytes, files, bytes until it was ready
for (const [p, n, t] of got) {
  const k = kind(p);
  const e = by.get(k) ?? [0, 0, 0];
  by.set(k, [e[0] + n, e[1] + 1, e[2] + (t <= ready ? n : 0)]);
}
const mb = (list) => list.reduce((a, g) => a + g[1], 0) / 1e6;
console.log(' in all        files  until it was ready');
for (const [k, [n, c, r]] of [...by].sort((a, b) => b[1][0] - a[1][0]).slice(0, 25))
  console.log(
    `${(n / 1000).toFixed(0).padStart(7)} kB ${String(c).padStart(4)} ${(r / 1000).toFixed(0).padStart(7)} kB  ${k}`,
  );
const first = mb(got.filter((g) => g[2] <= ready));
console.log(`ready after ${((ready - t0) / 1000).toFixed(1)} s with ${first.toFixed(2)} MB`);
console.log(`${after} s later: ${mb(got).toFixed(2)} MB in ${got.length} files (limit ${LIMIT_MB} MB)`);
if (first > LIMIT_MB) process.exitCode = 1;
