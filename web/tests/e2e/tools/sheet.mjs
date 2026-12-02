// Dev helper: a contact sheet of screenshots (a grid, each shot captioned with its file name).
// Usage (in web/): node tests/e2e/tools/sheet.mjs <out.png> [--cols 3] a.png b.png …
// Also imported by look.mjs and tests/visual/hotspots.mjs.
import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** Writes `files` as a `cols`-wide grid, 1440 px across, to `out` (with an open `browser`). */
export async function contactSheet(browser, files, out, cols = 3) {
  const w = Math.floor(1440 / cols);
  const cells = files
    .map((f) => {
      const b64 = readFileSync(f).toString('base64');
      return `<figure><img src="data:image/png;base64,${b64}"><figcaption>${f.split(/[\\/]/).pop()}</figcaption></figure>`;
    })
    .join('');
  const page = await browser.newPage({ viewport: { width: 1440, height: 400 } });
  await page.setContent(
    `<style>body{margin:0;display:grid;grid-template-columns:repeat(${cols},${w}px);font:12px sans-serif}figure{margin:0;position:relative}img{width:${w}px;display:block}figcaption{position:absolute;top:0;left:0;background:#000;color:#fff;padding:1px 4px}</style>${cells}`,
  );
  await page.screenshot({ path: out, fullPage: true });
  await page.close();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const i = args.indexOf('--cols');
  const cols = i >= 0 ? Number(args.splice(i, 2)[1]) : 3;
  const [out, ...files] = args;
  if (!out || !files.length) {
    console.error('usage: node tests/e2e/tools/sheet.mjs out.png [--cols 3] a.png b.png …');
    process.exit(1);
  }
  const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined });
  await contactSheet(browser, files, out, cols);
  await browser.close();
}
