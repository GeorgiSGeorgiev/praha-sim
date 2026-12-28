// Turns keep clear of the corner house (user 2026-12-28: "during turns cars can go through building corners"). The
// curve of a turn begins some metres before the node and ends as far after it, so it cuts the corner; where a house
// stands there it begins later and ends sooner, or on one side only, until the body passes. The walls near the nodes
// come with the map data (pipeline pack/house_room.py). Worked out once, when the lanes are laid.
import { CORNER_UNIT_M, type NetworkData } from '../data/network';
import { NEAR_LEN, type Links } from './links';
import type { TurnPath } from './path';
import { ROOM_STEP_M } from './track-room';

/** Half a car's length and width, with a hand's breadth beside it (m). */
const HALF_L = 2.25;
const HALF_W = 0.9 + 0.1;
const STEP_M = 0.7;
/** The turn's lengths before and after the node are cut to these shares, but no shorter than this (m). */
const SHARES = [1, 0.8, 0.62, 0.48, 0.36];
const LEAST_M = 2.6;
/** A body this little into a wall is clear of it (m). */
const CLEAR_M = 0.02;
const SWEEPS = 2;

/** How far a lane lies over to pass a corner (m, right positive), and how fast it eases back along the street. */
const OVER_M = [-0.5, 0.5, -1, 1, -1.6];
const SLOPE = 0.16;

function rowOf(path: TurnPath, L: Links, l: number): Float32Array {
  const had = path.room.get(l);
  if (had) return had;
  const row = new Float32Array(Math.ceil(L.length[l]! / ROOM_STEP_M) + 1);
  path.room.set(l, row);
  path.hasRoom[l] = 1;
  return row;
}

/** Lays the lanes of l over by `by` m along its turn at one end, less and less behind it. */
function over(row: Float32Array, len: number, inward: boolean, path: TurnPath, l: number, by: number): void {
  const r = inward ? path.turnIn(l) : path.turnOut(l);
  for (let k = 0; k < row.length; k++) {
    const s = Math.min(k * ROOM_STEP_M, len);
    const off = Math.max(0, (inward ? len - s : s) - r) * SLOPE;
    row[k] = row[k]! + Math.sign(by) * Math.max(Math.abs(by) - off, 0);
  }
}

/** Wall points round the nodes: node → x, z pairs. */
export type Corners = Map<number, Float32Array>;

/** The wall points of the map data by node, those of streets the editor left as they are. */
export function cornersOf(net: NetworkData): Corners {
  const out: Corners = new Map();
  const C = net.corners;
  if (!C) return out;
  for (let q = 0; q < C.node.length; q++) {
    const n = C.node[q]!;
    if (n >= net.nodeX.length) continue;
    const at = new Float32Array(2 * (C.start[q + 1]! - C.start[q]!));
    for (let k = C.start[q]!, w = 0; k < C.start[q + 1]!; k++) {
      at[w++] = net.nodeX[n]! + (C.dx[k]! - 128) * CORNER_UNIT_M;
      at[w++] = net.nodeZ[n]! + (C.dz[k]! - 128) * CORNER_UNIT_M;
    }
    out.set(n, at);
  }
  return out;
}

/** Shortens the turns that would cut into a house; returns how many turns were in one before, and after. */
export function turnsPastHouses(L: Links, path: TurnPath, corners: Corners): [number, number] {
  const p = new Float64Array(NEAR_LEN);
  const lay = (at: Float32Array): number => {
    const c = Math.cos(p[3]!);
    const s = Math.sin(p[3]!);
    let deep = 0;
    for (let k = 0; k < at.length; k += 2) {
      const dx = at[k]! - p[0]!;
      const dz = at[k + 1]! - p[2]!;
      const u = HALF_L - Math.abs(dx * c + dz * s);
      if (u <= 0) continue;
      const v = HALF_W - Math.abs(-dx * s + dz * c);
      if (v > 0) deep = Math.max(deep, Math.min(u, v));
    }
    return deep;
  };
  /** How deep the bodies of all lanes of l get into the walls `at` on the way to m. */
  const deepest = (l: number, m: number, at: Float32Array): number => {
    const len = L.length[l]!;
    let deep = 0;
    for (let lane = 0; lane < L.lanes[l]!; lane++) {
      const into = path.laneInto(l, m, lane);
      const lat = path.laneLat(l, lane, len);
      for (let s = Math.max(0, len - path.turnIn(l) - 1); s < len; s += STEP_M) {
        path.point(l, s, path.laneLat(l, lane, s), lane, lat, 0, -1, m, p);
        deep = Math.max(deep, lay(at));
      }
      for (let s = 0; s < Math.min(path.turnOut(m) + 1, L.length[m]!); s += STEP_M) {
        path.point(m, s, path.laneLat(m, into, s), into, lat, 0, l, -1, p);
        deep = Math.max(deep, lay(at));
      }
    }
    return deep;
  };
  let [before, after] = [0, 0];
  for (const [node, at] of corners) {
    const ins: number[] = [];
    const outs: number[] = [];
    for (let k = L.inStart[node]!; k < L.inStart[node + 1]!; k++)
      if (L.valid[L.inList[k]!]) ins.push(L.inList[k]!);
    for (let k = L.outStart[node]!; k < L.outStart[node + 1]!; k++)
      if (L.valid[L.outList[k]!]) outs.push(L.outList[k]!);
    const total = (ls: number[], ms: number[]): number => {
      let sum = 0;
      for (const l of ls) for (const m of ms) if (m !== (l ^ 1)) sum += deepest(l, m, at);
      return sum;
    };
    const count = (): number => {
      let n = 0;
      for (const l of ins) for (const m of outs) if (m !== (l ^ 1) && deepest(l, m, at) > CLEAR_M) n++;
      return n;
    };
    const had = count();
    if (!had) continue;
    before += had;
    // each street's end by itself, the others as they are: the longest curve that is as clear as any
    const best = (l: number, inward: boolean): void => {
      const r0 = inward ? path.turnIn(l) : path.turnOut(l);
      let [take, least] = [r0, Infinity];
      for (const f of SHARES) {
        const r = Math.max(r0 * f, Math.min(LEAST_M, r0));
        path.setTurn(l, inward, r);
        const d = inward ? total([l], outs) : total(ins, [l]);
        if (d < least - 0.05) [take, least] = [r, d];
        if (d <= CLEAR_M) break;
      }
      path.setTurn(l, inward, take);
      if (least <= CLEAR_M) return;
      // … or its lane lies over there: the car swings out, or keeps to the middle
      const row = rowOf(path, L, l);
      const was = row.slice();
      let keep = was;
      for (const by of OVER_M) {
        row.set(was);
        over(row, L.length[l]!, inward, path, l, by);
        const d = inward ? total([l], outs) : total(ins, [l]);
        if (d < least - 0.05) [keep, least] = [row.slice(), d];
        if (d <= CLEAR_M) break;
      }
      row.set(keep);
    };
    for (let q = 0; q < SWEEPS && count(); q++) {
      for (const l of ins) best(l, true);
      for (const m of outs) best(m, false);
    }
    after += count();
  }
  return [before, after];
}
