// Whom do vehicles drive through? The body of a car, a lorry, a bus and a tram is laid along every lane, every turn and
// every line of the city, and every trunk, post, shelter, lamp, bench and bin that stands in one is counted, with the
// worst places; and the crowns that hang lower than a lorry, over the lanes. On the built data:
//   npx vite build -c tests/e2e/tools/node.config.ts --ssr tests/e2e/tools/bodycheck.ts --outDir <dir> --emptyOutDir
//   node <dir>/bodycheck.js [base] [rows]
import { readFileSync } from 'node:fs';
import type { DataIndex } from '../../../src/data/catalog';
import { decodeContainer, fetchBinary, fetchJson, maybeGunzip } from '../../../src/data/decode';
import { parseTile, QMARGIN, QSCALE } from '../../../src/data/tile';
import { decodeNetwork, EDGE_TUNNEL } from '../../../src/sim/data/network';
import { decodeTransit, MODE, VF_UNDERGROUND } from '../../../src/sim/data/transit';
import { Junctions } from '../../../src/sim/traffic/junctions';
import { buildLinks, NEAR_LEN, VF_UNDER } from '../../../src/sim/traffic/links';
import { TurnPath } from '../../../src/sim/traffic/path';
import { ShapeCursor } from '../../../src/sim/transit/timetable';

const base = process.argv[2] ?? 'http://localhost:4173/';
const rows = +(process.argv[3] ?? 12);
/** Half lengths and widths (sim/kinds.ts); a lorry only where one fits (roads of class 0–5). */
const BODY = { car: [2.25, 0.9], lorry: [4.25, 1.25], bus: [6, 1.28], tram: [7, 1.25] } as const;
type Body = keyof typeof BODY;
/** Trucks and buses are this high (m); crowns must stay above. */
const TALL_M = 3.6;
const STEP_M = 1;
/** A tree whose crown starts above the vehicles (pack/street_trees.py). */
const RAISED = 8;
const CELL = 10;

const index = await fetchJson<DataIndex>(`${base}data/index.json`);
const G = index.globals as unknown as Record<string, string>;
const net = decodeNetwork(await fetchBinary(`${base}data/${G.network}`));
const transit = decodeTransit(await fetchBinary(`${base}data/${G.transit}`));

/** What stands: kind, x, z, radius, crown radius and the height under the crown (trees). */
interface Thing {
  kind: string;
  x: number;
  z: number;
  r: number;
  crown: number;
  low: number;
  hit: Partial<Record<Body, number>>;
  over: number;
  /** Height (m), where things stand over each other (walls, parapets). */
  y: number;
  /** What drove there when it was deepest. */
  who?: string;
}
const things: Thing[] = [];
const cells = new Map<number, Thing[]>();
const key = (x: number, z: number): number =>
  (Math.floor(x / CELL) + 4096) * 8192 + Math.floor(z / CELL) + 4096;
const add = (kind: string, x: number, z: number, r: number, crown = 0, low = 0, y = NaN): void => {
  const t: Thing = { kind, x, z, r, crown, low, hit: {}, over: 0, y };
  things.push(t);
  const k = key(x, z);
  const c = cells.get(k);
  if (c) c.push(t);
  else cells.set(k, [t]);
};
const want = [...index.tiles];
await Promise.all(
  Array.from({ length: 8 }, async () => {
    for (let t = want.pop(); t; t = want.pop()) {
      const p = index.tilePath.replace('{lod}', '0').replace('{tx}', `${t.tx}`).replace('{tz}', `${t.tz}`);
      const { trees } = parseTile(decodeContainer(await maybeGunzip(await fetchBinary(`${base}data/${p}`))));
      for (let i = 0; i < trees.height.length; i++) {
        const x = trees.xz[2 * i]! / QSCALE - QMARGIN + t.tx * index.tileSize;
        const z = trees.xz[2 * i + 1]! / QSCALE - QMARGIN + t.tz * index.tileSize;
        const h = trees.height[i]! / 2;
        const wide = h * (trees.flags[i]! & 1 ? 0.38 : 0.5);
        // (render/tiles/tree-shape.ts: the trunk and the underside of the crown)
        if (h > 2.5) add('tree', x, z, wide * 0.034, wide / 2, trees.flags[i]! & RAISED ? 4 : h * 0.27);
      }
    }
  }),
);
const stops = await fetchJson<{ posts: number[][]; shelters: number[][] }>(`${base}data/${G.stops}`);
for (const p of stops.posts) add('post', p[0]!, p[1]!, 0.05);
for (const [x, z, , a, l, d] of stops.shelters as [number, number, number, number, number, number][])
  for (const [u, v] of [
    [-d / 2, -l / 2],
    [-d / 2, 0],
    [-d / 2, l / 2],
    [d / 2, -l / 2],
    [d / 2, l / 2],
  ] as const)
    // prettier-ignore
    add('shelter', x + u * Math.cos(a) - v * Math.sin(a), z + u * Math.sin(a) + v * Math.cos(a), 0.05);
const file = process.env.FURNITURE;
if (file || G.furniture) {
  const f = (file ? JSON.parse(readFileSync(file, 'utf8')) : await fetchJson(`${base}data/${G.furniture}`)) as Record<'benches' | 'bins' | 'lamps', number[][]>; // prettier-ignore
  for (const b of f.benches)
    for (const s of [-0.8, 0, 0.8])
      add('bench', b[0]! - Math.sin(b[3]!) * s, b[1]! + Math.cos(b[3]!) * s, 0.25);
  for (const b of f.bins) add('bin', b[0]!, b[1]!, 0.22);
  for (const b of f.lamps) add('lamp', b[0]!, b[1]!, 0.08);
}

// walls, parapets, the sides of ramps and cuttings (solids.json; the posts and pieces in it are counted above)
const solids = await fetchJson<{ lines: number[][] }>(`${base}data/${G.solids}`);
for (const q of solids.lines) {
  if (q[1] === 2) continue; // the water's edge
  let [x, z, y] = [q[2]! / 10, q[3]! / 10, q[4]! / 10];
  for (let k = 5; k + 2 < q.length; k += 3) {
    const [dx, dz, dy] = [q[k]! / 10, q[k + 1]! / 10, q[k + 2]! / 10];
    const n = Math.floor(Math.hypot(dx, dz) / 0.7);
    if (Math.hypot(dx, dz) > 2.5)
      for (let i = 0; i <= n; i++)
        add('wall', x + (dx * i) / n, z + (dz * i) / n, q[0]! / 100, 0, 0, y + (dy * i) / n);
    [x, z, y] = [x + dx, z + dz, y + dy];
  }
}

let where = '';
const deep = (t: Thing): number => Math.max(0, ...Object.values(t.hit));
function lay(body: Body, x: number, z: number, h: number, y: number): void {
  const [hl, hw] = BODY[body];
  const c = Math.cos(h);
  const s = Math.sin(h);
  for (let i = -1; i <= 1; i++)
    for (let j = -1; j <= 1; j++)
      for (const t of cells.get(key(x + i * CELL, z + j * CELL)) ?? []) {
        if (Math.abs(t.y - y) > 1.5) continue;
        const u = Math.abs((t.x - x) * c + (t.z - z) * s) - hl;
        const v = Math.abs(-(t.x - x) * s + (t.z - z) * c) - hw;
        const out = Math.hypot(Math.max(u, 0), Math.max(v, 0)) + Math.min(Math.max(u, v), 0);
        if (out < t.r) {
          if (t.r - out > deep(t)) t.who = where;
          t.hit[body] = Math.max(t.hit[body] ?? 0, t.r - out);
        }
        // the crown is a ball: how far above the ground it is there
        if (body !== 'car' && t.crown && out < t.crown * 0.9 && t.low < TALL_M)
          t.over = Math.max(t.over, t.crown - out);
      }
}

const L = buildLinks(net);
const path = new TurnPath(net, L, new Junctions(net, L));
const pt = new Float64Array(NEAR_LEN);
const under = (l: number): boolean => {
  let u = (net.edgeFlags[l >> 1]! & EDGE_TUNNEL) !== 0;
  for (let v = net.vertStart[l >> 1]!; v < net.vertStart[(l >> 1) + 1]!; v++)
    u ||= (net.vflags[v]! & VF_UNDER) !== 0;
  return u;
};
const len0 = (l: number): string => L.length[l]!.toFixed(0);
const drive = (l: number, n: number, lane: number, from: number, to: number): void => {
  const lat = path.laneLat(l, lane, L.length[l]!);
  for (let s = from; s < to; s += STEP_M) {
    where = `edge ${l >> 1} class ${net.edgeCls[l >> 1]} lane ${lane}/${L.lanes[l]}+${L.valid[l ^ 1] ? L.lanes[l ^ 1] : 0} flags ${net.edgeFlags[l >> 1]} s ${s.toFixed(0)}/${len0(l)}${n < 0 ? '' : ` to ${n >> 1}`} off ${lat.toFixed(1)}`;
    path.point(l, s, n < 0 ? path.laneLat(l, lane, s) : lat, lane, lat, 0, -1, n, pt);
    lay('car', pt[0]!, pt[2]!, pt[3]!, pt[1]!);
    if (net.edgeCls[l >> 1]! <= 5) lay('lorry', pt[0]!, pt[2]!, pt[3]!, pt[1]!);
  }
};
for (let l = 0; l < L.n; l++) {
  if (!L.valid[l] || under(l)) continue;
  const len = L.length[l]!;
  for (let lane = 0; lane < L.lanes[l]!; lane++) {
    drive(l, -1, lane, 0, len);
    for (let k = L.outStart[L.to[l]!]!; k < L.outStart[L.to[l]! + 1]!; k++) {
      const n = L.outList[k]!;
      if (n === (l ^ 1) || !L.valid[n] || under(n)) continue;
      drive(l, n, lane, Math.max(0, len - path.turnIn(l)), len);
      const into = path.laneInto(l, n, lane);
      const lat = path.laneLat(l, lane, len);
      for (let s = 0; s < Math.min(path.turnOut(n), L.length[n]!); s += STEP_M) {
        where = `edge ${n >> 1} class ${net.edgeCls[n >> 1]} from ${l >> 1}`;
        path.point(n, s, path.laneLat(n, into), into, lat, 0, l, -1, pt);
        lay('car', pt[0]!, pt[2]!, pt[3]!, pt[1]!);
        if (Math.max(net.edgeCls[l >> 1]!, net.edgeCls[n >> 1]!) <= 5)
          lay('lorry', pt[0]!, pt[2]!, pt[3]!, pt[1]!);
      }
    }
  }
}
const mode = new Int16Array(transit.shapeStart.length - 1).fill(-1);
for (let t = 0; t < transit.tripRoute.length; t++)
  mode[transit.patShape[transit.profPattern[transit.tripProfile[t]!]!]!] = transit.routeMode[transit.tripRoute[t]!]!; // prettier-ignore
const [a, b, cur] = [new Float64Array(5), new Float64Array(5), new ShapeCursor()];
const been = new Set<string>();
for (let sh = 0; sh < mode.length; sh++) {
  const m = mode[sh];
  const body: Body | '' = m === MODE.tram ? 'tram' : m === MODE.bus || m === MODE.trolleybus ? 'bus' : '';
  if (!body) continue;
  const [v0, v1] = [transit.shapeStart[sh]!, transit.shapeStart[sh + 1]! - 1];
  for (let v = v0; v < v1; v++) {
    if (transit.svf[v]! & VF_UNDERGROUND) continue;
    const id = `${body}${[v, v + 1].map((q) => `${transit.sx[q]!.toFixed(1)},${transit.sz[q]!.toFixed(1)}`)}`;
    if (been.has(id)) continue;
    been.add(id);
    where = `shape ${sh} vertex ${v}`;
    for (let s = transit.sd[v]!; s < transit.sd[v + 1]!; s += STEP_M) {
      cur.at(transit, sh, s - BODY[body][0], a);
      cur.at(transit, sh, s + BODY[body][0], b);
      lay(
        body,
        (a[0]! + b[0]!) / 2,
        (a[2]! + b[2]!) / 2,
        Math.atan2(b[2]! - a[2]!, b[0]! - a[0]!),
        (a[1]! + b[1]!) / 2,
      );
    }
  }
}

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
