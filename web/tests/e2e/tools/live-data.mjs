// A preview of a build without the city's data on this computer: /data comes from the live site (kept in memory).
//   node tests/e2e/tools/live-data.mjs <dist folder> <port>
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
const [dir, port] = process.argv.slice(2);
const LIVE = 'https://georgisgeorgiev.github.io/praha-sim';
const T = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.ogg': 'audio/ogg',
  '.wasm': 'application/wasm',
};
const kept = new Map();
createServer(async (q, r) => {
  const u = decodeURIComponent(new URL(q.url, 'http://x').pathname);
  try {
    if (u.startsWith('/data/')) {
      if (!kept.has(u))
        kept.set(
          u,
          fetch(LIVE + u).then(async (a) => ({
            s: a.status,
            t: a.headers.get('content-type') ?? '',
            b: Buffer.from(await a.arrayBuffer()),
          })),
        );
      const a = await kept.get(u);
      r.writeHead(a.s, { 'content-type': a.t });
      return r.end(a.b);
    }
    const p = join(dir, normalize(u === '/' ? '/index.html' : u));
    const b = await readFile(p);
    r.writeHead(200, { 'content-type': T[extname(p)] ?? 'application/octet-stream' });
    r.end(b);
  } catch {
    kept.delete(u);
    r.writeHead(404);
    r.end();
  }
}).listen(+port, () => console.log('ready'));
