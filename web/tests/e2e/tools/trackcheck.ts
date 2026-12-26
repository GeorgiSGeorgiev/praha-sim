// Which stretches of track two trams, or a tram and a bus, cannot use at once (M9 round 1): the stretches on which
// bodies going opposite ways reach into each other in the built data, with the geometry the simulation settles the way by (sim/transit/track-conflicts.ts).
//   npx vite build -c tests/e2e/tools/node.config.ts --ssr tests/e2e/tools/trackcheck.ts --outDir <dir> --emptyOutDir
// RAW=1: the bus lines as they are in the data (sim/transit/bus-line.ts moves them clear of the trams).
//   node <dir>/trackcheck.js [base=http://localhost:4173/] [rows=20] [box=x0,z0,x1,z1 (the built area: tracks elsewhere are the timetable's rough lines)]
import { decodeTransit, MODE } from '../../../src/sim/data/transit';
import { BusLines } from '../../../src/sim/transit/bus-line';
import { shapeModes, smoothRailShapes } from '../../../src/sim/transit/smooth';
import { BLOCK_M, TrackConflicts, type Body } from '../../../src/sim/transit/track-conflicts';

const [base = 'http://localhost:4173/', rows = '20', box = '-2590,-2500,2780,3060'] = process.argv.slice(2);
const index = (await (await fetch(`${base}data/index.json`)).json()) as { globals: Record<string, string> };
const d = decodeTransit(await (await fetch(`${base}data/${index.globals.transit}`)).arrayBuffer());
smoothRailShapes(d);
if (process.env.RAW !== '1') {
  const t0 = performance.now();
  const L = new BusLines(d);
  L.settle(null);
  console.log(
    `bus lines moved: ${(L.moved / 1000).toFixed(1)} km in ${(performance.now() - t0).toFixed(0)} ms`,
  );
}
const mode = shapeModes(d);
const geo = new TrackConflicts(d);
const tram: Body = { id: 0, len: 14, half: 1.25 };
const bus: Body = { id: 1, len: 12, half: 1.275 };
const len = (s: number): number => d.sd[d.shapeStart[s + 1]! - 1]!;
const of = (m: number): number[] => Array.from(mode.keys()).filter((s) => mode[s] === m && len(s) > 30);
const [x0, z0, x1, z1] = box.split(',').map(Number) as [number, number, number, number];
interface Metre {
  x: number;
  z: number;
  h: number;
  right: number;
  left: number;
}
/** The metres of all shapes of a mode, those of the same track (the many lines on it) once. */
function metres(m: number, b: Body): Map<number, Metre[]> {
  const seen = new Set<string>();
  const cells = new Map<number, Metre[]>();
  for (const s of of(m))
    for (let k = 0; k * BLOCK_M < len(s); k++) {
      const p = geo.reachOf(s, b, k);
      for (let i = 0; i < BLOCK_M; i++) {
        const q = {
          x: p.x[i]!,
          z: p.z[i]!,
          h: Math.atan2(p.s[i]!, p.c[i]!),
          right: p.right[i]!,
          left: p.left[i]!,
        };
        const key = `${Math.round(q.x)},${Math.round(q.z)},${Math.round(q.h * 6)}`;
        if (q.x < x0 || q.z < z0 || q.x > x1 || q.z > z1) continue;
        if (seen.has(key)) continue;
        seen.add(key);
        const c = Math.floor(q.x / 8) * 65536 + Math.floor(q.z / 8);
        (cells.get(c) ?? cells.set(c, []).get(c)!).push(q);
      }
    }
  return cells;
}
const trams = metres(MODE.tram, tram);
const buses = metres(MODE.bus, bus);
/** Stretches on which bodies going opposite ways (within 25°) reach into each other: [metres, how far right the other is in the middle case, deepest, x, z]. */
for (const [name, a, b] of [
  ['tram-tram', trams, trams],
  ['tram-bus', trams, buses],
] as const) {
  // prettier-ignore
  const hit = new Map<string, number>();
  const sides = new Map<string, number>();
  for (const [c, list] of a)
    for (const p of list) {
      let deep = 0;
      let lat = 0;
      for (const o of [0, 1, -1, 65536, -65536, 65535, 65537, -65535, -65537])
        for (const q of b.get(c + o) ?? []) {
          if (Math.cos(p.h - q.h) > -0.9) continue;
          const [dx, dz] = [q.x - p.x, q.z - p.z];
          const side = Math.cos(p.h) * dz - Math.sin(p.h) * dx;
          if (Math.abs(Math.cos(p.h) * dx + Math.sin(p.h) * dz) > 1) continue;
          const other = Math.sin(q.h) * dx - Math.cos(q.h) * dz;
          const by = (side >= 0 ? p.right : p.left) + (other >= 0 ? q.right : q.left) - Math.abs(side);
          if (by > deep) {
            deep = by;
            lat = side;
          }
        }
      if (deep > 0.02) {
        const k = `${Math.floor(p.x / 4)},${Math.floor(p.z / 4)}`;
        if (!(hit.get(k)! > deep)) sides.set(k, lat);
        hit.set(k, Math.max(hit.get(k) ?? 0, deep));
      }
    }
  const out: number[][] = [];
  const done = new Set<string>();
  for (const k of hit.keys()) {
    if (done.has(k)) continue;
    const todo = [k];
    const lats: number[] = [];
    done.add(k);
    let [n, deep, sx, sz] = [0, 0, 0, 0];
    while (todo.length) {
      const [x, z] = todo.pop()!.split(',').map(Number) as [number, number];
      n++;
      lats.push(sides.get(`${x},${z}`)!);
      deep = Math.max(deep, hit.get(`${x},${z}`)!);
      sx += x * 4;
      sz += z * 4;
      for (let i = -2; i <= 2; i++)
        for (let j = -2; j <= 2; j++) {
          const q = `${x + i},${z + j}`;
          if (hit.has(q) && !done.has(q)) {
            done.add(q);
            todo.push(q);
          }
        }
    }
    lats.sort((p, q) => p - q);
    out.push([n * 4, +lats[n >> 1]!.toFixed(1), +deep.toFixed(2), Math.round(sx / n), Math.round(sz / n)]);
  }
  out.sort((p, q) => q[0]! - p[0]!);
  const over = (m: number): number => out.filter((r) => r[0]! > m).length;
  console.log(name, 'stretches', out.length, 'over 40 m', over(40), '80 m', over(80), '150 m', over(150));
  for (const r of out.slice(0, Number(rows))) console.log('  ', r.join(' '));
}
