// The sides of a burning building a street reaches (M6b Part 4b, user 2026-12-18: engines work "from all
// sides of the building"): besides the street nearest it, one stand place on each other street that runs
// along another facade. Found once per call from the building's outline and the links' grid.
import { EDGE_TUNNEL, type NetworkData } from '../data/network';
import { GRID, linkPoint, type Links } from './links';
import type { Site } from './scene-types';
import { nearestOnRing } from '../outline';

/** A street this near a facade serves it (m, from the facade's middle to the street's centreline). */
const SIDE_ROAD_M = 25;
/** Facades shorter than this are no side of their own (m). */
const FACADE_MIN_M = 6;
/** Two facades facing within this cosine of each other (45°) are one side. */
const SAME_SIDE_COS = 0.7;
/** A stand needs a street at least this long (m), of a class cars drive on (06 class_id, service roads too). */
const LINK_MIN_M = 25;
const CLASS_MAX = 9;
const MAX_SIDES = 3;

const pt = new Float64Array(5);

/** Places on other sides than `main`'s, for the building outline `ring` (x, z pairs). */
export function sideSites(net: NetworkData, L: Links, ring: readonly number[], main: Site): Site[] {
  const out: Site[] = [];
  const n = ring.length >> 1;
  if (n < 3) return out;
  let cx = 0;
  let cz = 0;
  let area = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    cx += ring[2 * i]! / n;
    cz += ring[2 * i + 1]! / n;
    area += ring[2 * i]! * ring[2 * j + 1]! - ring[2 * j]! * ring[2 * i + 1]!;
  }
  const o = area >= 0 ? 1 : -1;
  const m = Math.hypot(main.x - cx, main.z - cz) || 1;
  const taken: number[] = [(main.x - cx) / m, (main.z - cz) / m]; // the sides' directions
  const edges = new Set([main.l >> 1]);
  // the longest facades first
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => len(ring, b) - len(ring, a));
  for (const i of order) {
    if (out.length >= MAX_SIDES) break;
    const j = (i + 1) % n;
    const ln = len(ring, i);
    if (ln < FACADE_MIN_M) break;
    // the facade's outward normal
    const nx = (o * (ring[2 * j + 1]! - ring[2 * i + 1]!)) / ln;
    const nz = (-o * (ring[2 * j]! - ring[2 * i]!)) / ln;
    let same = false;
    for (let k = 0; k < taken.length; k += 2)
      if (nx * taken[k]! + nz * taken[k + 1]! > SAME_SIDE_COS) same = true;
    if (same) continue;
    const s = near(
      net,
      L,
      (ring[2 * i]! + ring[2 * j]!) / 2,
      (ring[2 * i + 1]! + ring[2 * j + 1]!) / 2,
      nx,
      nz,
      edges,
    );
    if (!s) continue;
    edges.add(s.l >> 1);
    taken.push(nx, nz);
    out.push(s);
  }
  return out;
}

function len(ring: readonly number[], i: number): number {
  const j = (i + 1) % (ring.length >> 1);
  return Math.hypot(ring[2 * j]! - ring[2 * i]!, ring[2 * j + 1]! - ring[2 * i + 1]!);
}

/** The street nearest (x, z) on the side (nx, nz) faces, not one of `edges`. */
function near(
  net: NetworkData,
  L: Links,
  x: number,
  z: number,
  nx: number,
  nz: number,
  edges: ReadonlySet<number>,
): Site | null {
  let best = SIDE_ROAD_M;
  let bl = -1;
  let bs = 0;
  const c = Math.floor((x - L.minX) / GRID);
  const r = Math.floor((z - L.minZ) / GRID);
  for (let rr = Math.max(0, r - 1); rr <= Math.min(L.rows - 1, r + 1); rr++)
    for (let cc = Math.max(0, c - 1); cc <= Math.min(L.cols - 1, c + 1); cc++)
      for (let k = L.gridStart[rr * L.cols + cc]!; k < L.gridStart[rr * L.cols + cc + 1]!; k++) {
        const l = L.gridList[k]!;
        const e = l >> 1;
        if (!L.valid[l] || edges.has(e) || L.length[l]! < LINK_MIN_M || L.cls[l]! > CLASS_MAX) continue;
        if (net.edgeFlags[e]! & EDGE_TUNNEL) continue;
        for (let s = 2; s < L.length[l]!; s += 4) {
          linkPoint(net, L, l, s, 0, 0, pt);
          const dx = pt[0]! - x;
          const dz = pt[2]! - z;
          const d = Math.hypot(dx, dz);
          if (d >= best || dx * nx + dz * nz < 0.6 * d) continue;
          best = d;
          bl = l;
          bs = s;
        }
      }
  if (bl < 0) return null;
  linkPoint(net, L, bl, bs, L.offset0[bl]!, 0, pt);
  return { l: bl, s: bs, x: pt[0]!, z: pt[2]! };
}

/** Of the places on a street about equally near the facade (within this, m), the one before its middle. */
const ABOUT_M = 2;
/** The facade's own street lies within this of it (m). */
const FACADE_ROAD_M = 40;

/** The place on the street nearest any facade of outline `ring`: where the first engines stand; null: none near. `not`: edges left out. */
export function facadeSite(
  net: NetworkData,
  L: Links,
  ring: readonly number[],
  not: ReadonlySet<number>,
): Site | null {
  const n = ring.length >> 1;
  if (n < 3) return null;
  let cx = 0;
  let cz = 0;
  for (let i = 0; i < n; i++) {
    cx += ring[2 * i]! / n;
    cz += ring[2 * i + 1]! / n;
  }
  let best = FACADE_ROAD_M;
  let mid = Infinity;
  let bl = -1;
  let bs = 0;
  const c = Math.floor((cx - L.minX) / GRID);
  const r = Math.floor((cz - L.minZ) / GRID);
  const at = new Float64Array(2);
  const seen = new Set<number>(not);
  for (let rr = Math.max(0, r - 1); rr <= Math.min(L.rows - 1, r + 1); rr++)
    for (let cc = Math.max(0, c - 1); cc <= Math.min(L.cols - 1, c + 1); cc++)
      for (let k = L.gridStart[rr * L.cols + cc]!; k < L.gridStart[rr * L.cols + cc + 1]!; k++) {
        const l = L.gridList[k]!;
        const e = l >> 1;
        if (seen.has(e) || !L.valid[l] || L.length[l]! < LINK_MIN_M || L.cls[l]! > CLASS_MAX) continue;
        if (net.edgeFlags[e]! & EDGE_TUNNEL) continue;
        seen.add(e);
        for (let s = 2; s < L.length[l]!; s += 3) {
          linkPoint(net, L, l, s, 0, 0, pt);
          const d = nearestOnRing(ring, cx, cz, pt[0]!, pt[2]!, 0, at);
          const m = Math.hypot(pt[0]! - cx, pt[2]! - cz);
          if (d > best + ABOUT_M || (d > best - ABOUT_M && m >= mid)) continue;
          best = Math.min(best, d);
          mid = m;
          bl = l;
          bs = s;
        }
      }
  if (bl < 0) return null;
  linkPoint(net, L, bl, bs, L.offset0[bl]!, 0, pt);
  return { l: bl, s: bs, x: pt[0]!, z: pt[2]! };
}

/** On which side of the site's link (x, z) lies: 1 right, -1 left. */
export function sideOf(net: NetworkData, L: Links, at: Site, x: number, z: number): number {
  linkPoint(net, L, at.l, at.s, 0, 0, pt);
  const hx = Math.cos(pt[3]!);
  const hz = Math.sin(pt[3]!);
  return hx * (z - pt[2]!) - hz * (x - pt[0]!) >= 0 ? 1 : -1;
}
