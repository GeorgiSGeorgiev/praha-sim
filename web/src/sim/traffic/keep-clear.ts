// Stop lines before tram tracks (M6b Part 2). A stop line lay a fixed distance before its junction's
// node, and where a tram track crosses the approach just before the junction (Spálená's tracks run
// some metres east of the street's line, so Lazarská's cars stopped on them) a car waiting at red
// stood on the track: the tram waited for the car, the car for its green, and the next car took its
// place on the track, which held the tram for hours (the M6b soak at Národní). A real stop line lies
// before the tracks. Laid once per network and transit data: for each approach into a junction, the
// last APPROACH_M of every lane are walked against the tram tracks near them, and the stop line moves
// back to before the first crossing (a track running along the lane is not a crossing).
import type { NetworkData } from '../data/network';
import { MODE, VF_UNDERGROUND, type TransitData } from '../data/transit';
import type { Junctions } from './junctions';
import { LANE_W, linkPoint, type Links } from './links';

/** Length of an approach looked at (m), and the step of its walk. */
const APPROACH_M = 30;
const STEP_M = 1;
/** Grid cell of the track index (m). */
const CELL_M = 10;
/** A track meeting the lane at under this sine runs along it (≈ 20°): not a crossing. */
const SIN_MIN = 0.34;
/** Half the swept width of a tram plus a margin (m); along the lane it grows with the crossing's slant. */
const TRAM_HALF_M = 1.7;
const SLANT_MAX_M = 6;
/** A track and a lane more than this apart in height do not meet (a deck over a street, m). */
const LEVEL_M = 3;
/** The stop line moves back at most this share of the approach's length. */
const SHARE_MAX = 0.6;

function cellKey(x: number, z: number): number {
  return (Math.floor(x / CELL_M) + 32768) * 65536 + (Math.floor(z / CELL_M) + 32768);
}

/** Tram track segments (vertex index of each segment's start) by grid cell. */
export function trackIndex(d: TransitData): Map<number, number[]> {
  const tram = new Uint8Array(d.shapeStart.length - 1);
  for (let t = 0; t < d.tripRoute.length; t++)
    if (d.routeMode[d.tripRoute[t]!] === MODE.tram) tram[d.patShape[d.profPattern[d.tripProfile[t]!]!]!] = 1;
  const grid = new Map<number, number[]>();
  // many routes share a track: a segment is kept once per pair of rounded ends
  const seen = new Set<string>();
  for (let k = 0; k < tram.length; k++) {
    if (!tram[k]) continue;
    for (let i = d.shapeStart[k]!; i < d.shapeStart[k + 1]! - 1; i++) {
      if (d.svf[i]! & VF_UNDERGROUND) continue;
      const ax = d.sx[i]!;
      const az = d.sz[i]!;
      const bx = d.sx[i + 1]!;
      const bz = d.sz[i + 1]!;
      const key = `${Math.round(ax * 2)},${Math.round(az * 2)},${Math.round(bx * 2)},${Math.round(bz * 2)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const len = Math.hypot(bx - ax, bz - az);
      const n = Math.max(1, Math.ceil(len / (CELL_M / 2)));
      let last = -1;
      for (let j = 0; j <= n; j++) {
        const c = cellKey(ax + ((bx - ax) * j) / n, az + ((bz - az) * j) / n);
        if (c === last) continue;
        last = c;
        const list = grid.get(c);
        if (list) {
          if (list[list.length - 1] !== i) list.push(i);
        } else grid.set(c, [i]);
      }
    }
  }
  return grid;
}

/**
 * Moves each approach's stop line (J.stopBack) back to before the first tram track crossing its
 * lanes near the junction. Returns how many approaches moved.
 */
export function keepTracksClear(
  net: NetworkData,
  L: Links,
  J: Junctions,
  d: TransitData,
  grid: Map<number, number[]> = trackIndex(d),
): number {
  if (!grid.size) return 0;
  const p = new Float64Array(5);
  let moved = 0;
  for (let l = 0; l < L.n; l++) {
    if (!L.valid[l] || !J.isJunction[L.to[l]!] || J.internal(l)) continue;
    const len = L.length[l]!;
    const s0 = Math.max(0, len - APPROACH_M);
    let first = Infinity; // the stop line needed: distance from the link's end (m)
    for (let k = 0; k < L.lanes[l]!; k++) {
      const lat = L.offset0[l]! + k * LANE_W;
      linkPoint(net, L, l, s0, lat, 0, p);
      let px = p[0]!;
      let pz = p[2]!;
      for (let s = s0 + STEP_M; s <= len + 1e-3; s += STEP_M) {
        const sc = Math.min(s, len);
        linkPoint(net, L, l, sc, lat, 0, p);
        const qx = p[0]!;
        const qz = p[2]!;
        const qy = p[1]!;
        // the cells of both ends (a crossing near a cell's edge)
        const c0 = cellKey(px, pz);
        const c1 = cellKey(qx, qz);
        let hit = -1;
        const l0 = grid.get(c0);
        if (l0) hit = crossing(d, l0, px, pz, qx, qz, qy);
        const l1 = c1 !== c0 ? grid.get(c1) : undefined;
        if (l1) {
          const h1 = crossing(d, l1, px, pz, qx, qz, qy);
          if (h1 >= 0 && (hit < 0 || h1 < hit)) hit = h1;
        }
        {
          if (hit >= 0) {
            // the lane meets the track at sc − STEP·(1 − hit); its front must stop before the
            // track's swept width, which a slanted crossing stretches along the lane
            const at = sc - STEP_M * (1 - hit);
            const need = len - at + Math.min(TRAM_HALF_M / Math.max(lastSin, SIN_MIN), SLANT_MAX_M);
            first = Math.min(first, need);
            break;
          }
        }
        px = qx;
        pz = qz;
      }
    }
    if (first === Infinity) continue;
    const back = Math.min(first, SHARE_MAX * len);
    if (back > J.stopBack[l]!) {
      J.stopBack[l] = back;
      moved++;
    }
  }
  return moved;
}

let lastSin = 1;

/** Fraction along p→q where it crosses a track segment of `list` at a real angle, or −1. */
function crossing(
  d: TransitData,
  list: number[],
  px: number,
  pz: number,
  qx: number,
  qz: number,
  qy: number,
): number {
  const rx = qx - px;
  const rz = qz - pz;
  const rl = Math.hypot(rx, rz) || 1;
  let best = -1;
  for (const i of list) {
    const ax = d.sx[i]!;
    const az = d.sz[i]!;
    const sx = d.sx[i + 1]! - ax;
    const sz = d.sz[i + 1]! - az;
    const den = rx * sz - rz * sx;
    const sl = Math.hypot(sx, sz) || 1;
    const sin = Math.abs(den) / (rl * sl);
    if (sin < SIN_MIN) continue;
    const t = ((ax - px) * sz - (az - pz) * sx) / den;
    const u = ((ax - px) * rz - (az - pz) * rx) / den;
    if (t < 0 || t > 1 || u < 0 || u > 1) continue;
    // a deck over the street (or the street over the track): no crossing
    const ty = d.sy[i]!;
    if (Number.isFinite(ty) !== Number.isFinite(qy)) continue;
    if (Number.isFinite(ty) && Math.abs(ty - qy) > LEVEL_M) continue;
    if (best < 0 || t < best) {
      best = t;
      lastSin = sin;
    }
  }
  return best;
}

/** True if (x, z) lies within r m of a tram track (`grid` from trackIndex; r ≤ CELL_M). */
export function nearTrack(
  d: TransitData,
  grid: Map<number, number[]>,
  x: number,
  z: number,
  r: number,
): boolean {
  for (let dc = -1; dc <= 1; dc++)
    for (let dr = -1; dr <= 1; dr++) {
      const list = grid.get(cellKey(x + dc * CELL_M, z + dr * CELL_M));
      if (!list) continue;
      for (const i of list) {
        const ax = d.sx[i]!;
        const az = d.sz[i]!;
        const sx = d.sx[i + 1]! - ax;
        const sz = d.sz[i + 1]! - az;
        const l2 = sx * sx + sz * sz || 1;
        const u = Math.min(1, Math.max(0, ((x - ax) * sx + (z - az) * sz) / l2));
        const ex = x - ax - u * sx;
        const ez = z - az - u * sz;
        if (ex * ex + ez * ez < r * r) return true;
      }
    }
  return false;
}
