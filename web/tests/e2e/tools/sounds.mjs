// Renders typical places (soundsview/places.ts) through the real soundscape, offline in the installed Edge, to WAV
// files: to listen to, and to measure with pipeline/sounds/places.py. About a minute for all.
//   node tests/e2e/tools/sounds.mjs OUTDIR [--src OTHER/src] [--only square-noon,weir] [--volume 1]
// An older version for comparison (inside web/, so that its packages are found):
//   git archive COMMIT src | tar -x -C test-results/old
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const args = process.argv.slice(2);
const opt = (k) => (args.includes(k) ? args[args.indexOf(k) + 1] : undefined);
const out = args[0];
if (!out || out.startsWith('--'))
  throw new Error('usage: node tests/e2e/tools/sounds.mjs OUTDIR [--src DIR] [--only a,b]');
mkdirSync(out, { recursive: true });
const root = fileURLToPath(new URL('../../../', import.meta.url));
const server = await createServer({
  configFile: false,
  root,
  logLevel: 'error',
  cacheDir: resolve(root, `test-results/vite-sounds${opt('--src') ? '-other' : ''}`),
  resolve: {
    alias: [
      {
        find: /^.*\/src\/audio\/soundscape$/,
        replacement: resolve(root, opt('--src') ?? 'src', 'audio/soundscape.ts').replaceAll('\\', '/'),
      },
    ],
  },
  server: { port: 5391, host: '127.0.0.1', hmr: false, watch: null },
});
await server.listen();
const url = `${server.resolvedUrls.local[0]}tests/e2e/tools/soundsview/index.html`;
const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined });
const open = async () => {
  const page = await browser.newPage();
  await page.addInitScript((v) => localStorage.setItem('sound', JSON.stringify({ volume: v })), Number(opt('--volume') ?? 0.6)); // prettier-ignore
  page.on('pageerror', (e) => console.error('pageerror', e.message));
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && console.error(m.text().slice(0, 300)));
  await page.goto(url);
  await page.waitForFunction(() => window.places);
  return page;
};
const first = await open();
const only = opt('--only')?.split(',');
const list = (await first.evaluate(() => window.places)).filter((p) => !only || only.includes(p));
const stats = {};
const work = async (page) => {
  for (let id = list.shift(); id; id = list.shift()) {
    const h = await page.evaluate((i) => window.hear(i), id);
    writeFileSync(`${out}/${id}.wav`, Buffer.from(h.wav, 'base64'));
    stats[id] = { voices: h.voices, sounds: h.sounds.sort() };
    console.log(id, h.voices, h.sounds.join(' '));
  }
};
await Promise.all([work(first), work(await open())]);
writeFileSync(`${out}/stats.json`, JSON.stringify(stats, null, 1));
await browser.close();
await server.close();
