// Stop lines before tram tracks (M6b Part 2). A stop line lay a fixed distance before its junction's
// node, and where a tram track crosses the approach just before the junction (Spálená's tracks run
// some metres east of the street's line, so Lazarská's cars stopped on them) a car waiting at red
// stood on the track: the tram waited for the car, the car for its green, and the next car took its
// place on the track, which held the tram for hours (the M6b soak at Národní). A real stop line lies
// before the tracks. Laid once per network and transit data: for each approach into a junction, the
// last APPROACH_M of every lane are walked against the tram tracks near them, and the stop line moves
// back to before the first crossing (a track running along the lane is not a crossing).
import type { NetworkData } from '../data/network';
import { WALK, type PedData } from '../data/peds';
import { crossedLinks } from './cross-links';
import { INSIDE, type Signals } from './signals';
import { MODE, VF_UNDERGROUND, type TransitData } from '../data/transit';
import type { SimDataUrls } from '../protocol';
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
/** Cosine from which a path runs along a track (37°). */
const ALONG_COS = 0.8;
/** Before a stop line at least this much of the link is left (m). */
const STOP_ROOM_M = 3;
/** The stop line moves back at most this share of the approach's length. */
const SHARE_MAX = 0.6;
const AROUND_M = 300;

export function cellKey(x: number, z: number): number {
  return (Math.floor(x / CELL_M) + 32768) * 65536 + (Math.floor(z / CELL_M) + 32768);
}

const onRoad = (mode: number): boolean => mode === MODE.bus || mode === MODE.trolleybus;

/**
 * Tram track segments (vertex index of each segment's start) by grid cell; `road`: and the lines buses take; only
 * those within AROUND_M of the built `area` (the lines of the whole city took the first tick a second).
 */
export function trackIndex(d: TransitData, road = false, area?: SimDataUrls['area']): Map<number, number[]> {
  const tram = new Uint8Array(d.shapeStart.length - 1);
  for (let t = 0; t < d.tripRoute.length; t++)
    if (d.routeMode[d.tripRoute[t]!] === MODE.tram || (road && onRoad(d.routeMode[d.tripRoute[t]!]!)))
      tram[d.patShape[d.profPattern[d.tripProfile[t]!]!]!] = 1;
  const grid = new Map<number, number[]>();
  // many routes share a track: a segment is kept once per pair of rounded ends
  const seen = new Map<number, number[]>();
  const point = (x: number, z: number): number =>
    (Math.round(x * 2) + 262144) * 1048576 + Math.round(z * 2) + 262144;
  for (let k = 0; k < tram.length; k++) {
    if (!tram[k]) continue;
    for (let i = d.shapeStart[k]!; i < d.shapeStart[k + 1]! - 1; i++) {
      if (d.svf[i]! & VF_UNDERGROUND) continue;
      const ax = d.sx[i]!;
      const az = d.sz[i]!;
      const bx = d.sx[i + 1]!;
      const bz = d.sz[i + 1]!;
      if (area && (Math.max(ax, bx) < area.minX - AROUND_M || Math.min(ax, bx) > area.maxX + AROUND_M))
        continue;
      if (area && (Math.max(az, bz) < area.minZ - AROUND_M || Math.min(az, bz) > area.maxZ + AROUND_M))
        continue;
      const to = point(bx, bz);
      const known = seen.get(point(ax, az));
      if (known?.includes(to)) continue;
      if (known) known.push(to);
      else seen.set(point(ax, az), [to]);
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

/** A zebra whose middle lies this near the end of an approach has its stop line before it (m). */
const ZEBRA_REACH_M = 22;
/** Half a zebra's depth and the gap a stop line keeps to it (m). */
const ZEBRA_HALF_M = 3;

/**
 * Moves the stop line of every approach that ends at a junction or a light back to before a crossing
 * just ahead of it: cars waited for their green standing on the zebra, and the people whose green it
 * was waited for the cars (user 2026-12-22). Returns how many approaches moved.
 */
export function keepZebrasClear(net: NetworkData, L: Links, J: Junctions, sig: Signals, p: PedData): number {
  const n = p.net;
  let moved = 0;
  for (let e = 0; e < n.edgeCls.length; e++) {
    if (n.edgeCls[e] !== WALK.crossing) continue;
    const a = n.vertStart[e]!;
    const b = n.vertStart[e + 1]! - 1;
    if (Number.isFinite(n.vy[a]!)) continue; // on a deck or in an underpass
    crossedLinks(net, L, n.vx[a]!, n.vz[a]!, n.vx[b]!, n.vz[b]!, (l, s, sin) => {
      // (in a roundabout, where nobody waits at a line: people are seen, and who holds back for one that comes in does
      // so at the entry. Its line was 11 m before it, and no car in the ring could stop for it in time)
      if (L.round[l]! >= 0) return;
      const light = sig.group[l]! < INSIDE;
      if (!light && (!J.isJunction[L.to[l]!] || J.internal(l))) return;
      const len = L.length[l]!;
      const need = len - s + ZEBRA_HALF_M / sin;
      if (len - s > ZEBRA_REACH_M || need > len - STOP_ROOM_M || need <= J.stopBack[l]!) return;
      J.stopBack[l] = need;
      moved++;
    });
  }
  return moved;
}

let lastSin = 1;
/** How squarely the last crossing found was (sine of the angle). */
export const crossSin = (): number => lastSin;

/** Fraction along p→q where it crosses a track segment of `list` at a real angle, or −1. */
export function crossing(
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

/** Half a long section (m): the body lies on the chord between its ends. */
const SECTION_HALF_M = 7;

/** How far the middle of a section over vertex i lies beside the track, towards (nx, nz) (m; 0 on the other side). */
function bulge(d: TransitData, i: number, nx: number, nz: number): number {
  let a = i;
  let b = i;
  while (a > 0 && d.sd[a - 1]! < d.sd[a]! && d.sd[i]! - d.sd[a]! < SECTION_HALF_M) a--;
  while (b + 1 < d.sd.length && d.sd[b + 1]! > d.sd[b]! && d.sd[b]! - d.sd[i]! < SECTION_HALF_M) b++;
  const l0 = d.sd[i]! - d.sd[a]!;
  const l1 = d.sd[b]! - d.sd[i]!;
  if (l0 < 1 || l1 < 1) return 0;
  const f = l0 / (l0 + l1);
  const x = d.sx[a]! + (d.sx[b]! - d.sx[a]!) * f - d.sx[i]!;
  const z = d.sz[a]! + (d.sz[b]! - d.sz[a]!) * f - d.sz[i]!;
  return Math.max(0, Math.min(1.2, x * nx + z * nz));
}

/**
 * How far right of the nearest track that runs against heading h the point (x, z) lies (m), if less than r
 * (≤ CELL_M); r when there is none, or it lies on its other side.
 */
export function oncomingTrack(
  d: TransitData,
  grid: Map<number, number[]>,
  x: number,
  z: number,
  h: number,
  r: number,
): number {
  let best = r;
  const hx = Math.cos(h);
  const hz = Math.sin(h);
  for (let dc = -1; dc <= 1; dc++)
    for (let dr = -1; dr <= 1; dr++) {
      const list = grid.get(cellKey(x + dc * CELL_M, z + dr * CELL_M));
      if (!list) continue;
      for (const i of list) {
        const sx = d.sx[i + 1]! - d.sx[i]!;
        const sz = d.sz[i + 1]! - d.sz[i]!;
        const len = Math.sqrt(sx * sx + sz * sz);
        if (len < 1e-6 || (sx * hx + sz * hz) / len > -0.9) continue;
        const ex = x - d.sx[i]!;
        const ez = z - d.sz[i]!;
        const u = (ex * sx + ez * sz) / (len * len);
        if (u < -0.05 || u > 1.05) continue;
        let across = (sz * ex - sx * ez) / len; // + left of the track, which is right of it as the lane runs
        if (across <= 0) continue;
        across = Math.max(0.01, across - bulge(d, i, sz / len, -sx / len));
        if (across < best) best = across;
      }
    }
  return best;
}

/**
 * How far (x, z) must move to stand r m from the middle of a tram track that runs along heading h there
 * (a footpath drawn on or right beside the rails): the shift in `out`; false when none is that near.
 */
export function besideTrack(
  d: TransitData,
  grid: Map<number, number[]>,
  x: number,
  z: number,
  h: number,
  r: number,
  out: Float64Array,
): boolean {
  let best = r;
  let found = false;
  const cos2 = ALONG_COS * ALONG_COS;
  const hx = Math.cos(h);
  const hz = Math.sin(h);
  for (let dc = -1; dc <= 1; dc++)
    for (let dr = -1; dr <= 1; dr++) {
      const list = grid.get(cellKey(x + dc * CELL_M, z + dr * CELL_M));
      if (!list) continue;
      for (const i of list) {
        const sx = d.sx[i + 1]! - d.sx[i]!;
        const sz = d.sz[i + 1]! - d.sz[i]!;
        const ex = x - d.sx[i]!;
        const ez = z - d.sz[i]!;
        const l2 = sx * sx + sz * sz;
        const c = sx * hx + sz * hz;
        if (l2 < 1e-12 || c * c < cos2 * l2) continue;
        const u = ex * sx + ez * sz;
        if (u < -0.05 * l2 || u > 1.05 * l2) continue;
        const l = Math.sqrt(l2);
        const across = (sx * ez - sz * ex) / l; // + right of the track
        if (Math.abs(across) >= best) continue;
        best = Math.abs(across);
        const need = (across >= 0 ? 1 : -1) * r - across;
        out[0] = (-sz / l) * need;
        out[1] = (sx / l) * need;
        found = true;
      }
    }
  return found;
}
