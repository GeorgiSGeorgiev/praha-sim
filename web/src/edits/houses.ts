// New houses in a tile (M8 projects, pipeline content/projects.py): each is appended to the tile's
// buildings with its own facade record and edges, so it is meshed, lit, shadowed, picked and faded like
// any other house. Pure functions (the mesh workers import this).
import { BFLAG, FACADE_BYTES, QMARGIN, QSCALE, TILE, type TileBuildings, type TileTrees } from '../data/tile';

export interface NewHouse {
  id: number;
  /** Outline, scene x, z pairs, no closing corner. */
  ring: number[];
  /** Courtyards, x, z pairs each. */
  yards?: number[][];
  /** Stands on another house: no way in. */
  upper?: boolean;
  /** Wall foot (m Bpv) and height over it (m). */
  y: number;
  h: number;
  floors: number;
  /** Building use class (docs/schemas.md useClass). */
  use: number;
  /** 32-byte facade record. */
  f: number[];
}

const STREET = 1;
const COURTYARD = 2;
/** Walls shorter than this have no windows. */
const MIN_WALL_M = 2;
const q = (m: number): number => Math.min(65535, Math.max(0, Math.round((m + QMARGIN) * QSCALE)));

/** The tile a house belongs to: that of its middle. */
export function houseTile(h: { ring: readonly number[] }, size = TILE): [number, number] {
  let x = 0;
  let z = 0;
  for (let i = 0; i < h.ring.length; i += 2) {
    x += h.ring[i]!;
    z += h.ring[i + 1]!;
  }
  const n = h.ring.length / 2;
  return [Math.floor(x / n / size), Math.floor(z / n / size)];
}

function grown<T extends Uint8Array | Uint16Array | Uint32Array>(a: T, add: readonly number[]): T {
  const out = new (a.constructor as new (n: number) => T)(a.length + add.length);
  out.set(a);
  out.set(add, a.length);
  return out;
}

/** The tile's buildings with the houses of `list` that belong to it; `B` itself when there are none. */
export function addHouses(
  B: TileBuildings,
  tx: number,
  tz: number,
  base: number,
  list: readonly NewHouse[],
): TileBuildings {
  const mine = list.filter((h) => {
    const [x, z] = houseTile(h);
    return x === tx && z === tz && h.ring.length >= 6;
  });
  if (!mine.length) return B;
  const xz: number[] = [];
  const edges: number[] = [];
  const facade: number[] = [];
  const cm = (y: number): number => Math.min(65535, Math.max(0, Math.round((y - base) * 100)));
  const holes: number[] = [];
  const verts: number[] = [];
  for (const h of mine) {
    const rec = h.f.length === FACADE_BYTES ? h.f : new Array<number>(FACADE_BYTES).fill(0);
    facade.push(...rec);
    const bay = Math.max(1.5, rec[10]! / 10);
    [h.ring, ...(h.yards ?? [])].forEach((ring, r) => {
      const n = ring.length / 2;
      holes.push(r ? 1 : 0);
      verts.push(n);
      for (let i = 0; i < ring.length; i += 2) xz.push(q(ring[i]! - tx * TILE), q(ring[i + 1]! - tz * TILE));
      const len = Array.from({ length: n }, (_, i) => {
        const j = (i + 1) % n;
        return Math.hypot(ring[2 * j]! - ring[2 * i]!, ring[2 * j + 1]! - ring[2 * i + 1]!);
      });
      // the way in is in the middle of the longest wall
      const longest = r || h.upper ? -1 : len.indexOf(Math.max(...len));
      for (let i = 0; i < n; i++) {
        const bays = len[i]! < MIN_WALL_M ? 0 : Math.min(255, Math.max(1, Math.round(len[i]! / bay)));
        edges.push(
          r ? COURTYARD : STREET,
          bays,
          bays && !r ? rec[11]! : 0,
          i === longest ? (bays >> 1) + 1 : 0,
        );
      }
    });
  }
  const zero = mine.map(() => 0);
  const tops = mine.map((h) => cm(h.y + h.h));
  return {
    ...B,
    count: B.count + mine.length,
    id: grown(
      B.id,
      mine.map((h) => h.id),
    ),
    flags: grown(
      B.flags,
      mine.map((h) => BFLAG.cap | BFLAG.heightEstimate | (h.use === 1 ? BFLAG.residential : 0)),
    ),
    roofShape: grown(B.roofShape, zero),
    useClass: grown(
      B.useClass,
      mine.map((h) => h.use),
    ),
    floors: grown(
      B.floors,
      mine.map((h) => h.floors),
    ),
    population: grown(B.population, zero),
    flats: grown(B.flats, zero),
    wallBottom: grown(
      B.wallBottom,
      mine.map((h) => cm(h.y)),
    ),
    roofMin: grown(B.roofMin, tops),
    eave: grown(B.eave, tops),
    ridge: grown(B.ridge, tops),
    rings: grown(
      B.rings,
      mine.map((h) => 1 + (h.yards?.length ?? 0)),
    ),
    hole: grown(B.hole, holes),
    ringVerts: grown(B.ringVerts, verts),
    xz: grown(B.xz, xz),
    faces: grown(B.faces, zero),
    facade: grown(B.facade, facade),
    // a tile without edges (older data) keeps none: the arrays must stay in step
    edges: B.count && !B.edges.length ? B.edges : grown(B.edges, edges),
  };
}

/** True when (x, z) lies inside the ring (x, z pairs). */
export function insideRing(ring: readonly number[], x: number, z: number): boolean {
  let hit = false;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const zi = ring[i + 1]!;
    const zj = ring[j + 1]!;
    if (zi > z !== zj > z && x < ((ring[j]! - ring[i]!) * (z - zi)) / (zj - zi) + ring[i]!) hit = !hit;
  }
  return hit;
}

/** The tile's trees without those standing in one of the areas (x, z pairs); `t` itself when none does. */
export function clearTrees(t: TileTrees, tx: number, tz: number, areas: readonly number[][]): TileTrees {
  if (!areas.length || !t.height.length) return t;
  const keep: number[] = [];
  for (let i = 0; i < t.height.length; i++) {
    const x = t.xz[2 * i]! / QSCALE - QMARGIN + tx * TILE;
    const z = t.xz[2 * i + 1]! / QSCALE - QMARGIN + tz * TILE;
    if (!areas.some((a) => insideRing(a, x, z))) keep.push(i);
  }
  if (keep.length === t.height.length) return t;
  return {
    xz: Uint16Array.from(keep.flatMap((i) => [t.xz[2 * i]!, t.xz[2 * i + 1]!])),
    height: Uint8Array.from(keep, (i) => t.height[i]!),
    flags: Uint8Array.from(keep, (i) => t.flags[i]!),
    crown: Uint8Array.from(keep, (i) => t.crown[i]!),
  };
}

/** Ground classes that stay as they are inside a site: water and what lies under a drawn water piece. */
const KEEP = new Set([14, 31]);

/** Paints ground classes over the tile's raster in place; pixels outside the area keep theirs. */
export function paintGround(
  g: { size: number; data: Uint8Array },
  tx: number,
  tz: number,
  areas: readonly { ring: number[]; cls: number }[],
): void {
  const m = TILE / g.size;
  for (const { ring, cls } of areas) {
    let x0 = Infinity;
    let x1 = -Infinity;
    let z0 = Infinity;
    let z1 = -Infinity;
    for (let i = 0; i < ring.length; i += 2) {
      x0 = Math.min(x0, ring[i]!);
      x1 = Math.max(x1, ring[i]!);
      z0 = Math.min(z0, ring[i + 1]!);
      z1 = Math.max(z1, ring[i + 1]!);
    }
    const c0 = Math.max(0, Math.floor((x0 - tx * TILE) / m));
    const c1 = Math.min(g.size - 1, Math.floor((x1 - tx * TILE) / m));
    const r0 = Math.max(0, Math.floor((z0 - tz * TILE) / m));
    const r1 = Math.min(g.size - 1, Math.floor((z1 - tz * TILE) / m));
    for (let r = r0; r <= r1; r++)
      for (let c = c0; c <= c1; c++) {
        const k = r * g.size + c;
        const v = g.data[k]!;
        if (v === 255 || KEEP.has(v)) continue;
        if (insideRing(ring, tx * TILE + (c + 0.5) * m, tz * TILE + (r + 0.5) * m)) g.data[k] = cls;
      }
  }
}
