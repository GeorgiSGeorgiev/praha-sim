// Pieces of the walking network nobody can walk out of (user 2026-12-28: a crowd shut up in the Klementinum's courts):
// how many, how long, how many people they are to hold, and how far the nearest other walkway is.
//   npx vite build -c tests/e2e/tools/node.config.ts --ssr tests/e2e/tools/islands.ts --outDir <dir> --emptyOutDir
//   node <dir>/islands.js [base] [rows]
import type { DataIndex } from '../../../src/data/catalog';
import { fetchBinary, fetchJson } from '../../../src/data/decode';
import { decodePeds } from '../../../src/sim/data/peds';

const base = process.argv[2] ?? 'http://localhost:4173/';
const rows = +(process.argv[3] ?? 25);
const index = await fetchJson<DataIndex>(`${base}data/index.json`);
const G = index.globals as unknown as Record<string, string>;
const d = decodePeds(await fetchBinary(`${base}data/${G.peds}`));
const { net } = d;
const density = d.density ?? new Float32Array(net.edgeFrom.length).fill(1);
const E = net.edgeFrom.length;
const up = Int32Array.from({ length: net.nodeX.length }, (_, i) => i);
const top = (i: number): number => {
  while (up[i] !== i) i = up[i] = up[up[i]!]!;
  return i;
};
const open = (e: number): boolean => density[e]! > 0;
for (let e = 0; e < E; e++) if (open(e)) up[top(net.edgeFrom[e]!)] = top(net.edgeTo[e]!);
interface Piece {
  edges: number[];
  m: number;
  people: number;
}
const pieces = new Map<number, Piece>();
for (let e = 0; e < E; e++) {
  if (!open(e)) continue;
  const t = top(net.edgeFrom[e]!);
  const p = pieces.get(t) ?? { edges: [], m: 0, people: 0 };
  pieces.set(t, p);
  p.edges.push(e);
  p.m += net.length[e]!;
  p.people += net.length[e]! * density[e]!;
}
const all = [...pieces.values()].sort((a, b) => b.m - a.m);
const total = all.reduce((q, p) => q + p.people, 0);
const main = new Set(all[0]!.edges.flatMap((e) => [net.edgeFrom[e]!, net.edgeTo[e]!]));
const cut = all.slice(1);
const share = (p: number): string => `${((100 * p) / total).toFixed(3)} %`;
console.log(JSON.stringify({ pieces: all.length, main_km: +(all[0]!.m / 1e3).toFixed(1), cut_km: +(cut.reduce((q, p) => q + p.m, 0) / 1e3).toFixed(1), people_cut_off: share(cut.reduce((q, p) => q + p.people, 0)) })); // prettier-ignore
for (const p of cut.sort((a, b) => b.people - a.people).slice(0, rows)) {
  let [best, at, to] = [Infinity, 0, 0];
  for (const n of new Set(p.edges.flatMap((e) => [net.edgeFrom[e]!, net.edgeTo[e]!])))
    for (const m of main) {
      const q = Math.hypot(net.nodeX[n]! - net.nodeX[m]!, net.nodeZ[n]! - net.nodeZ[m]!);
      if (q < best) [best, at, to] = [q, n, m];
    }
  console.log(`  ${share(p.people)} ${p.edges.length} ways ${p.m.toFixed(0)} m, nearest ${best.toFixed(1)} m: ${net.nodeX[at]!.toFixed(0)},${net.nodeZ[at]!.toFixed(0)} – ${net.nodeX[to]!.toFixed(0)},${net.nodeZ[to]!.toFixed(0)} e${p.edges[0]}`); // prettier-ignore
}
