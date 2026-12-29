// The body of a car, a lorry, a bus and a tram laid along every lane, every turn and every line of the city, and what
// stands in their way: trunks, posts, shelters, lamps, benches, bins, walls and parapets; and crowns that hang lower than
// a lorry. For the tool bodycheck.ts and the test walls-pilot.test.ts.
import type { DataIndex } from '../../../src/data/catalog';
import { decodeContainer } from '../../../src/data/decode';
import { BFLAG, parseTile, type Tile, QMARGIN, QSCALE } from '../../../src/data/tile';
import { KINDS, TREE_KIND, TREE_PRUNED } from '../../../src/render/trees/kinds';
import { heightAt, terrainGrid, type TerrainGrid } from '../../../src/render/worker/terrain-mesh';
import { addStepCuts } from '../../../src/render/worker/terrain-steps';
import { decodeNetwork, EDGE_TUNNEL } from '../../../src/sim/data/network';
import { decodeTransit, MODE, VF_UNDERGROUND } from '../../../src/sim/data/transit';
import { Junctions } from '../../../src/sim/traffic/junctions';
import { buildLinks, NEAR_LEN, VF_UNDER } from '../../../src/sim/traffic/links';
import { trackIndex } from '../../../src/sim/traffic/keep-clear';
import { roomBetweenHouses } from '../../../src/sim/traffic/house-room';
import { cornersOf, turnsPastHouses } from '../../../src/sim/traffic/house-turns';
import { TurnPath } from '../../../src/sim/traffic/path';
import { roomBesideTracks, roomBetweenHalves } from '../../../src/sim/traffic/track-room';
import { ShapeCursor } from '../../../src/sim/transit/timetable';

/** Half lengths and widths (sim/kinds.ts); a lorry only where one fits (roads of class 0–5). */
export const BODY = { car: [2.25, 0.9], lorry: [4.25, 1.25], bus: [6, 1.28], tram: [7, 1.25] } as const;
export type Body = keyof typeof BODY;
/** Trucks and buses are this high (m); crowns must stay above. */
const TALL_M = 3.6;
const STEP_M = 1;
const CELL = 10;

/** What stands: kind, x, z, radius, crown radius and the height under the crown (trees). */
export interface Thing {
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
  /** By how much a vehicle under this bridge is too high for it (m; whatever passes within some metres). */
  head?: number;
  /** What drove there when it was deepest. */
  who?: string;
}
/** What a line of solids.json is, by its half thickness in cm (pipeline pack/solids.py). */
export const WALLS: Record<number, string> = {
  8: 'railing',
  13: 'wall under a road',
  14: 'tunnel mouth',
  15: 'retaining wall',
  20: 'parapet',
};
export interface Driven {
  things: Thing[];
  deep(t: Thing): number;
  near(x: number, z: number): Thing[];
}
/** Reads a file of the published data (unpacked). */
export type Read = (rel: string) => Promise<ArrayBuffer>;
/** `own`: a furniture.json or solids.json to take in place of the published one. */
export async function driveAll(
  read: Read,
  own: { furniture?: unknown; solids?: unknown } = {},
): Promise<Driven> {
  const json = async (rel: string): Promise<unknown> => JSON.parse(new TextDecoder().decode(await read(rel)));
  const index = (await json('index.json')) as DataIndex;
  const G = index.globals as unknown as Record<string, string>;
  const net = decodeNetwork(await read(G.network!));
  const transit = decodeTransit(await read(G.transit!));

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
  // (a street that runs through a house has its opening there: pack/passages.py)
  const open = G.passages ? ((await json(G.passages)) as { passages: number[][] }).passages : [];
  const opened = (list: number[][], x: number, z: number): boolean =>
    list.some(([px, pz, h, w]) => {
      const [dx, dz] = [x - px!, z - pz!];
      if (Math.abs(dx) > 45 || Math.abs(dz) > 45) return false;
      const across = Math.abs(dz * Math.cos(h!) - dx * Math.sin(h!));
      return across < w! / 2 + 0.3 && Math.abs(dx * Math.cos(h!) + dz * Math.sin(h!)) < 40;
    });
  /** The outer walls that stand on the ground, every 0.6 m; not the houses a landmark's own model replaces. */
  function houses(tile: Tile, x0: number, z0: number): void {
    const b = tile.buildings;
    const own = open.filter((p) => Math.abs(p[0]! - x0 - 500) < 700 && Math.abs(p[1]! - z0 - 500) < 700);
    const q = (k: number): number => b.xz[k]! / QSCALE - QMARGIN;
    let [r, v] = [0, 0];
    for (let i = 0; i < b.count; i++)
      for (let k = 0; k < b.rings[i]!; k++, r++) {
        const n = b.ringVerts[r]!;
        if (!b.hole[r] && !(b.flags[i]! & BFLAG.landmarkHide))
          for (let a = 0; a < n; a++) {
            const [ax, az, bx, bz] = [q(2 * (v + a)), q(2 * (v + a) + 1), q(2 * (v + ((a + 1) % n))), q(2 * (v + ((a + 1) % n)) + 1)]; // prettier-ignore
            const m = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 0.6));
            for (let j = 0; j < m; j++) {
              const [x, z] = [ax + ((bx - ax) * j) / m, az + ((bz - az) * j) / m];
              if (!opened(own, x + x0, z + z0))
                add('house', x + x0, z + z0, 0.02, 0, 0, tile.base + b.wallBottom[i]! / 100);
            }
          }
        v += n;
      }
  }
  const grids = new Map<string, { g: TerrainGrid; base: number }>();
  const want = [...index.tiles];
  await Promise.all(
    Array.from({ length: 8 }, async () => {
      for (let t = want.pop(); t; t = want.pop()) {
        const p = index.tilePath.replace('{lod}', '0').replace('{tx}', `${t.tx}`).replace('{tz}', `${t.tz}`);
        const tile = parseTile(decodeContainer(await read(p)));
        const { trees } = tile;
        const g = terrainGrid(tile);
        addStepCuts(tile.lines, g);
        grids.set(`${t.tx},${t.tz}`, { g, base: tile.base });
        houses(tile, t.tx * index.tileSize, t.tz * index.tileSize);
        for (let i = 0; i < trees.height.length; i++) {
          const x = trees.xz[2 * i]! / QSCALE - QMARGIN + t.tx * index.tileSize;
          const z = trees.xz[2 * i + 1]! / QSCALE - QMARGIN + t.tz * index.tileSize;
          const h = trees.height[i]! / 2;
          const kind = KINDS[trees.flags[i]! & TREE_KIND]!;
          // (render/trees/kinds.ts: the trunk and the underside of the crown)
          const low = trees.flags[i]! & TREE_PRUNED ? 4 : h * kind.bole;
          if (h > 2.5) add('tree', x, z, h * kind.trunk, trees.crown[i]! / 8, low);
        }
      }
    }),
  );
  const stops = (await json(G.stops!)) as { posts: number[][]; shelters: number[][] };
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
  if (own.furniture || G.furniture) {
    const f = (own.furniture ?? (await json(G.furniture!))) as Record<'benches' | 'bins' | 'lamps', number[][]>; // prettier-ignore
    for (const b of f.benches)
      for (const s of [-0.8, 0, 0.8])
        add('bench', b[0]! - Math.sin(b[3]!) * s, b[1]! + Math.cos(b[3]!) * s, 0.25);
    for (const b of f.bins) add('bin', b[0]!, b[1]!, 0.22);
    for (const b of f.lamps) add('lamp', b[0]!, b[1]!, 0.08);
  }

  // walls, parapets, the sides of ramps and cuttings (solids.json; the posts and pieces in it are counted above)
  const solids = (own.solids ?? (await json(G.solids!))) as { lines: number[][] }; // prettier-ignore
  for (const q of solids.lines) {
    if (q[1] === 2) continue; // the water's edge
    let [x, z, y] = [q[2]! / 10, q[3]! / 10, q[4]! / 10];
    for (let k = 5; k + 2 < q.length; k += 3) {
      const [dx, dz, dy] = [q[k]! / 10, q[k + 1]! / 10, q[k + 2]! / 10];
      const n = Math.floor(Math.hypot(dx, dz) / 0.7);
      if (Math.hypot(dx, dz) > 2.5)
        for (let i = 0; i <= n; i++)
          add(
            WALLS[q[0]!] ?? 'garden wall',
            x + (dx * i) / n,
            z + (dz * i) / n,
            q[0]! / 100,
            0,
            0,
            y + (dy * i) / n,
          );
      [x, z, y] = [x + dx, z + dz, y + dy];
    }
  }

  /** The drawn ground: what drives without a height of its own stands on it. */
  function ground(x: number, z: number): number {
    const T = index.tileSize;
    const [tx, tz] = [Math.floor(x / T), Math.floor(z / T)];
    const t = grids.get(`${tx},${tz}`);
    return t ? t.base + heightAt(t.g, x - tx * T, z - tz * T) : NaN;
  }
  /** A parapet reaches this high above its deck; a body this high above its wheels; walls on the ground stand in it. */
  const RAIL_M = 1.1;
  const TALL: Record<Body, number> = { car: 1.5, lorry: 3.4, bus: 3.1, tram: 3.4 };
  /** Whether a body on height y is as high as a wall: a bridge's parapet overhead or below is no wall to it. */
  function level(t: Thing, y: number, body: Body): boolean {
    if (Number.isNaN(t.y) || Number.isNaN(y)) return true;
    if (t.kind === 'house') return Math.abs(y - t.y) < 2.5;
    if (t.kind === 'tunnel mouth') return false; // (it is open there)
    if (t.kind === 'wall under a road') return y < t.y - 0.4 && y > t.y - 12;
    if (t.kind === 'parapet' || t.kind === 'railing') {
      if (y >= t.y - 1) return y < t.y + RAIL_M;
      // under the bridge: its parapet is in nobody's way, but the deck may be too low
      if (y + TALL[body] > t.y) t.head = Math.max(t.head ?? 0, y + TALL[body] - t.y);
      return false;
    }
    // (a garden wall's height is the ground's at it; a retaining wall's is its top, with the street at its foot)
    return y < t.y + 1.5 && y > t.y - (t.kind === 'retaining wall' ? 12 : 2.5);
  }

  let where = '';
  const deep = (t: Thing): number => Math.max(0, ...Object.values(t.hit));
  function lay(body: Body, x: number, z: number, h: number, y: number): void {
    const [hl, hw] = BODY[body];
    const c = Math.cos(h);
    const s = Math.sin(h);
    if (Number.isNaN(y)) y = ground(x, z);
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++)
        for (const t of cells.get(key(x + i * CELL, z + j * CELL)) ?? []) {
          if (!level(t, y, body)) continue;
          const u = Math.abs((t.x - x) * c + (t.z - z) * s) - hl;
          const v = Math.abs(-(t.x - x) * s + (t.z - z) * c) - hw;
          const out = Math.hypot(Math.max(u, 0), Math.max(v, 0)) + Math.min(Math.max(u, v), 0);
          if (out < t.r) {
            if (t.r - out > deep(t)) t.who = `${where} ${(y - t.y).toFixed(1)} m over it`;
            t.hit[body] = Math.max(t.hit[body] ?? 0, t.r - out);
          }
          // the crown is a ball: how far above the ground it is there
          if (body !== 'car' && t.crown && out < t.crown * 0.9 && t.low < TALL_M)
            t.over = Math.max(t.over, t.crown - out);
        }
  }

  const L = buildLinks(net);
  const path = new TurnPath(net, L, new Junctions(net, L));
  // (the lanes lie over as in the simulation: traffic/index.ts)
  roomBetweenHalves(net, L, path);
  roomBesideTracks(net, L, path, transit, trackIndex(transit, true));
  roomBetweenHouses(net, L, path);
  turnsPastHouses(L, path, cornersOf(net));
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
          path.point(n, s, path.laneLat(n, into, s), into, lat, 0, l, -1, pt);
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

  const near = (x: number, z: number): Thing[] => cells.get(key(x, z)) ?? [];
  return { things, deep, near };
}

/** Pieces of a wall that touch are one place. */
export const wallKinds = new Set(['house', 'garden wall', ...Object.values(WALLS)]);
export interface Place {
  worst: Thing;
  n: number;
}
export function wallPlaces({ things, deep, near }: Driven): { inWall: Thing[]; places: Place[] } {
  // the walls by place: pieces that touch (within PLACE_M) are one, with its deepest piece
  const PLACE_M = 8;
  const inWall = things.filter((t) => wallKinds.has(t.kind) && deep(t) > 0.05);
  const seen = new Set<Thing>();
  const places: Place[] = [];
  for (const first of inWall) {
    if (seen.has(first)) continue;
    seen.add(first);
    const place = { worst: first, n: 0 };
    for (const queue = [first]; queue.length;) {
      const t = queue.pop()!;
      place.n++;
      if (deep(t) > deep(place.worst)) place.worst = t;
      for (let i = -1; i <= 1; i++)
        for (let j = -1; j <= 1; j++)
          for (const u of near(t.x + i * CELL, t.z + j * CELL)) {
            if (u.kind !== t.kind || seen.has(u) || deep(u) <= 0.05) continue;
            if (Math.hypot(u.x - t.x, u.z - t.z) > PLACE_M) continue;
            seen.add(u);
            queue.push(u);
          }
    }
    places.push(place);
  }
  return { inWall, places };
}
