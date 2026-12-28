// Whom do vehicles drive through? Prints what bodies.ts finds on the built data, with the worst places:
//   npx vite build -c tests/e2e/tools/node.config.ts --ssr tests/e2e/tools/bodycheck.ts --outDir <dir> --emptyOutDir
//   node <dir>/bodycheck.js [base] [rows]
// HITS=<file>: every piece in the way, as JSON.
// FURNITURE / SOLIDS=<file>: a furniture.json or solids.json not published yet.
import { readFileSync, writeFileSync } from 'node:fs';
import { fetchBinary, maybeGunzip } from '../../../src/data/decode';
import { BODY, type Body, driveAll, wallKinds, wallPlaces } from './bodies';

const base = process.argv[2] ?? 'http://localhost:4173/';
const rows = +(process.argv[3] ?? 12);
const DEEP_M = 0.5;
const own = (file?: string): unknown => (file ? JSON.parse(readFileSync(file, 'utf8')) : undefined);
const driven = await driveAll(async (rel) => maybeGunzip(await fetchBinary(`${base}data/${rel}`)), {
  furniture: own(process.env.FURNITURE),
  solids: own(process.env.SOLIDS),
});
const { things, deep } = driven;
for (const kind of [...new Set(things.map((t) => t.kind))]) {
  const all = things.filter((t) => t.kind === kind);
  const hit = all.filter((t) => deep(t) > 0).sort((p, q) => deep(q) - deep(p));
  const by = Object.fromEntries(
    (Object.keys(BODY) as Body[]).map((k) => [k, hit.filter((t) => t.hit[k]).length]),
  );
  const low = all.filter((t) => t.over > 0.3).length;
  console.log(JSON.stringify({ kind, all: all.length, hit: hit.length, ...by, over02m: hit.filter((t) => deep(t) > 0.2).length, ...(kind === 'tree' ? { lowCrowns: low } : {}) })); // prettier-ignore
  for (const t of hit.slice(0, rows)) console.log(`  ${t.x.toFixed(1)},${t.z.toFixed(1)} ${JSON.stringify(t.hit, (_, v) => (typeof v === 'number' ? +v.toFixed(2) : v))} ${t.who}`); // prettier-ignore
}

const { inWall, places } = wallPlaces(driven);
if (process.env.HITS) writeFileSync(process.env.HITS, JSON.stringify(inWall));
const lowDecks = things.filter((t) => (t.head ?? 0) > 0.3);
console.log(JSON.stringify({ piecesOfDecksTooLowForWhatPassesNear: lowDecks.length }));
const total: Record<string, number> = {};
for (const body of Object.keys(BODY) as Body[])
  for (const kind of wallKinds) {
    const n = inWall.filter((t) => t.kind === kind && (t.hit[body] ?? 0) > DEEP_M).length;
    total[`${body}, ${kind}`] = n;
  }
console.log(JSON.stringify({ wallPlaces: places.length, piecesDeeperThanHalfAMetre: total }));
places.sort((p, q) => q.n - p.n);
for (const { worst: t, n } of places.slice(0, rows * 4)) console.log(`  ${t.kind} ${n} ${t.x.toFixed(0)},${t.z.toFixed(0)} ${JSON.stringify(t.hit, (_, v) => (typeof v === 'number' ? +v.toFixed(2) : v))} ${t.who}`); // prettier-ignore
