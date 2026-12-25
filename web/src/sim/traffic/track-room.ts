// Room between lanes that lie too near each other (bug 3, 2026-12-25). Beside oncoming trams and buses: where a
// street's own line runs askew to its tram tracks, or a bus line's to it, a car lane lay so near the opposite one
// that all that came along it grazed the cars waiting. Between the halves of a street that splits round an island.
// The lanes there lie over towards the kerb by what is missing, eased in and out along the street.
import type { NetworkData } from '../data/network';
import type { TransitData } from '../data/transit';
import { oncomingTrack } from './keep-clear';
import { LANE_W, linkPoint, NEAR_LEN, type Links } from './links';
import type { TurnPath } from './path';
import { carLane0 } from './window';

/** The middle of a car lane keeps this far from the middle of the opposite track (m): half a tram, half a car, a hand. */
const APART_M = 2.6;
/** Looked at every so many metres along; the lane moves over by at most this much per metre. */
export const ROOM_STEP_M = 3;
const SLOPE = 0.09;
/** The most it moves over, and how far over the lane's edge may lie past the last lane's (m). */
const MOST_M = 1.9;

/** Eases a link's shifts in and out along it, and lays them into `path.room` (over any it has: the larger). */
function lay(path: TurnPath, l: number, row: Float32Array): void {
  const n = row.length;
  const step = SLOPE * ROOM_STEP_M;
  for (let k = 1; k < n; k++) row[k] = Math.max(row[k]!, row[k - 1]! - step);
  for (let k = n - 2; k >= 0; k--) row[k] = Math.max(row[k]!, row[k + 1]! - step);
  const had = path.room.get(l);
  if (had) for (let k = 0; k < n; k++) row[k] = Math.max(row[k]!, had[k]!);
  path.room.set(l, row);
  path.hasRoom[l] = 1;
}

/** Streets that go on as one another turn by less than this (cosine), and a shift smaller than this (m) ends there. */
const ON = 0.5;
const LEAST_M = 0.1;

const ends = (net: NetworkData, L: Links, l: number): [number, number] => {
  const p = new Float64Array(NEAR_LEN);
  linkPoint(net, L, l, 0, 0, 0, p);
  const h0 = p[3]!;
  linkPoint(net, L, l, L.length[l]!, 0, 0, p);
  return [h0, p[3]!];
};

/** From one link to the next, and to the one before, without a step: a link of a few metres is no room to ease in. */
function carryOn(net: NetworkData, L: Links, path: TurnPath): void {
  const step = SLOPE * ROOM_STEP_M;
  const todo = [...path.room.keys()];
  for (let q = 0; q < todo.length && q < 50000; q++) {
    const l = todo[q]!;
    const row = path.room.get(l)!;
    const [h0, h1] = ends(net, L, l);
    for (const after of [true, false]) {
      const at = after ? row[row.length - 1]! : row[0]!;
      if (at < LEAST_M) continue;
      const n = after ? L.to[l]! : L.from[l]!;
      const [start, list] = after ? [L.outStart, L.outList] : [L.inStart, L.inList];
      for (let k = start[n]!; k < start[n + 1]!; k++) {
        const m = list[k]!;
        // (onto one of the same width: into a wider street the lanes lead by themselves)
        if (m === (l ^ 1) || !L.valid[m] || L.offset0[m] !== L.offset0[l] || L.lanes[m] !== L.lanes[l])
          continue;
        const [g0, g1] = ends(net, L, m);
        if (Math.cos(after ? g0 - h1 : g1 - h0) < ON) continue;
        const len = Math.ceil(L.length[m]! / ROOM_STEP_M) + 1;
        const had = path.room.get(m);
        if ((had ? had[after ? 0 : len - 1]! : 0) >= at - 0.01) continue;
        const add = new Float32Array(len);
        for (let e = 0; e < len; e++) add[after ? e : len - 1 - e] = Math.max(0, at - e * step);
        lay(path, m, add);
        todo.push(m);
      }
    }
  }
}

/** The most a half is laid over at the fork (m): half of a street of three lanes. */
const FORK_M = 4.8;

/** Where a two-way street forks into two one-way halves, each begins (or ends) in that street's own lanes. */
function atForks(net: NetworkData, L: Links, rows: Map<number, Float32Array>): void {
  const turnOn = (h0: number, h1: number): boolean => Math.cos(h1 - h0) > ON;
  const put = (l: number, last: boolean, by: number): void => {
    if (by <= 0) return;
    const n = Math.ceil(L.length[l]! / ROOM_STEP_M) + 1;
    const row = rows.get(l) ?? rows.set(l, new Float32Array(n)).get(l)!;
    const k = last ? n - 1 : 0;
    row[k] = Math.max(row[k]!, Math.min(by, FORK_M));
  };
  for (let t = 0; t < L.n; t++) {
    // t: the two-way street, away from the fork
    if (!L.valid[t] || !L.valid[t ^ 1]) continue;
    const n = L.from[t]!;
    const [ht] = ends(net, L, t);
    let into = -1;
    let out = -1;
    for (let k = L.inStart[n]!; k < L.inStart[n + 1]!; k++) {
      const m = L.inList[k]!;
      if (L.valid[m] && !L.valid[m ^ 1] && turnOn(ends(net, L, m)[1], ht)) into = into < 0 ? m : -2;
    }
    for (let k = L.outStart[n]!; k < L.outStart[n + 1]!; k++) {
      const m = L.outList[k]!;
      if (L.valid[m] && !L.valid[m ^ 1] && turnOn(ht + Math.PI, ends(net, L, m)[0])) out = out < 0 ? m : -2;
    }
    if (into < 0 || out < 0) continue;
    // (each half's middle line to the middle of that street's lanes its way: further to the side at a slant)
    const mid = (l: number): number => L.offset0[l]! + ((L.lanes[l]! - 1) * LANE_W) / 2;
    put(into, true, mid(t) / Math.cos(ht - ends(net, L, into)[1]) - mid(into));
    put(out, false, mid(t ^ 1) / -Math.cos(ends(net, L, out)[0] - ht) - mid(out));
  }
}

/** Side by side when they pass within this of the same place (m), and only if they run this straight at each other. */
const NEAR_M = 2.5;
const OPPOSITE = -0.85;
/** Further on the wrong side of each other than this (m) they cross, and are left as they are. */
const CROSSED_M = -1.2;
const CELL = 4;

/**
 * Room between the two one-way halves of a street: where it splits round an island both begin at one point, and lay
 * over each other for the first 10 m or so. Drivers met head-on there in what are two lanes, a lorry and a car
 * with a tram behind each stood for good (2026-12-25). Each lies over to its right by half of what is missing.
 * Returns how many links got a shift.
 */
export function roomBetweenHalves(net: NetworkData, L: Links, path: TurnPath): number {
  const p = new Float64Array(NEAR_LEN);
  /** Per sample: link, step along it, x, z, heading. */
  const at: number[] = [];
  const cells = new Map<number, number[]>();
  const key = (x: number, z: number): number => Math.floor(x / CELL) * 100003 + Math.floor(z / CELL);
  for (let l = 0; l < L.n; l++) {
    if (!L.valid[l] || L.valid[l ^ 1]) continue;
    const n = Math.ceil(L.length[l]! / ROOM_STEP_M) + 1;
    for (let k = 0; k < n; k++) {
      linkPoint(net, L, l, Math.min(k * ROOM_STEP_M, L.length[l]!), L.offset0[l]!, 0, p);
      if (Number.isFinite(p[1]!)) continue; // (a deck)
      const c = key(p[0]!, p[2]!);
      (cells.get(c) ?? cells.set(c, []).get(c)!).push(at.length);
      at.push(l, k, p[0]!, p[2]!, p[3]!);
    }
  }
  const rows = new Map<number, Float32Array>();
  for (let a = 0; a < at.length; a += 5) {
    const [l, k, x, z, h] = [at[a]!, at[a + 1]!, at[a + 2]!, at[a + 3]!, at[a + 4]!];
    const [hx, hz] = [Math.cos(h), Math.sin(h)];
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++)
        for (const b of cells.get(key(x + i * CELL, z + j * CELL)) ?? []) {
          const m = at[b]!;
          if (m === l || hx * Math.cos(at[b + 4]!) + hz * Math.sin(at[b + 4]!) > OPPOSITE) continue;
          const dx = at[b + 2]! - x;
          const dz = at[b + 3]! - z;
          if (Math.abs(dx * hx + dz * hz) > NEAR_M) continue;
          const left = dx * hz - dz * hx;
          if (left < CROSSED_M || left >= APART_M) continue;
          const row =
            rows.get(l) ?? rows.set(l, new Float32Array(Math.ceil(L.length[l]! / ROOM_STEP_M) + 1)).get(l)!;
          row[k] = Math.max(row[k]!, Math.min((APART_M - left) / 2, MOST_M));
        }
  }
  atForks(net, L, rows);
  for (const [l, row] of rows) lay(path, l, row);
  carryOn(net, L, path);
  return rows.size;
}

/** Lays the shifts beside tracks into `path.room`; returns how many links got one. */
export function roomBesideTracks(
  net: NetworkData,
  L: Links,
  path: TurnPath,
  d: TransitData,
  grid: Map<number, number[]>,
): number {
  const p = new Float64Array(NEAR_LEN);
  let links = 0;
  for (let l = 0; l < L.n; l++) {
    if (!L.valid[l]) continue;
    const n = Math.ceil(L.length[l]! / ROOM_STEP_M) + 1;
    const lane0 = Math.min(carLane0(net, L, l), L.lanes[l]! - 1);
    const lat = L.offset0[l]! + lane0 * LANE_W;
    let row: Float32Array | null = null;
    for (let k = 0; k < n; k++) {
      linkPoint(net, L, l, Math.min(k * ROOM_STEP_M, L.length[l]!), lat, 0, p);
      if (Number.isFinite(p[1]!)) continue; // (a deck)
      const beside = oncomingTrack(d, grid, p[0]!, p[2]!, p[3]!, APART_M);
      if (beside >= APART_M) continue;
      row ??= new Float32Array(n);
      row[k] = Math.min(APART_M - beside, MOST_M);
    }
    if (!row) continue;
    lay(path, l, row);
    links++;
  }
  carryOn(net, L, path);
  return links;
}
