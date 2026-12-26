// The ways through a signalled junction, as drawn (M9 round 1, traffic step 3): from each approach's stop line by
// every way on and every lane that may take it, through the short links inside the junction and out. What crosses
// what is read off these, not off the directions of the streets.
import type { NetworkData } from '../data/network';
import type { Junctions } from './junctions';
import { TURN_BACK, TURN_LEFT, TURN_RIGHT } from './junctions';
import { carLane0 } from './lanes0';
import type { Links } from './links';
import { ARROW_L, ARROW_R, arrowOf, type Movements } from './movements';
import type { TurnPath } from './path';

/** Points along a way lie this far apart (m). */
export const STEP_M = 2;
/** A way is followed this far out of the junction (m), and a link this short between two lights is inside it. */
const OUT_M = 34;
const INSIDE_M = 40;
const DEPTH = 4;

/** Movements with a light of their own: everything else, left, right. */
export const MAIN = 0;
export const LEFT = 1;
export const RIGHT = 2;

export interface Way {
  /** x, z, heading per point; `out`: how many of them lie before the way has left the junction. */
  readonly p: Float64Array;
  readonly out: number;
  /** The link and lane it leaves on (-1: a tram). */
  readonly link: number;
  readonly lane: number;
  /** Heading at its start. */
  readonly h: number;
  readonly box: readonly [number, number, number, number];
}

export function way(pts: readonly number[], out: number, link: number, lane: number): Way {
  let [x0, z0, x1, z1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pts.length; i += 3) {
    x0 = Math.min(x0, pts[i]!);
    x1 = Math.max(x1, pts[i]!);
    z0 = Math.min(z0, pts[i + 1]!);
    z1 = Math.max(z1, pts[i + 1]!);
  }
  return { p: Float64Array.from(pts), out, link, lane, h: pts[2] ?? 0, box: [x0, z0, x1, z1] };
}

/** The ways from approach `l` of controller `c`, by light (MAIN, LEFT, RIGHT); `inside` is called for links within. */
export function waysOf(
  net: NetworkData,
  L: Links,
  J: Junctions,
  M: Movements,
  path: TurnPath,
  ctrl: Int32Array,
  l: number,
  inside: (m: number) => void,
): [Way[], Way[], Way[]] {
  const c = ctrl[L.to[l]!]!;
  const out: [Way[], Way[], Way[]] = [[], [], []];
  const entry = M.gate[l]! >= 0 ? M.gate[l]! : l;
  const through = (m: number): boolean =>
    J.internal(m) || m === M.gate[l] || (ctrl[L.to[m]!] === c && L.length[m]! < INSIDE_M);
  const own = [M.ownLane(l, ARROW_L), M.ownLane(l, ARROW_R)];
  const chain = [l];
  const go = (at: number, depth: number): void => {
    const b = L.to[at]!;
    for (let k = L.outStart[b]!; k < L.outStart[b + 1]!; k++) {
      const m = L.outList[k]!;
      if (!L.valid[m] || m === (at ^ 1) || chain.includes(m) || chain.includes(m ^ 1)) continue;
      chain.push(m);
      if (depth < DEPTH && through(m)) {
        inside(m);
        go(m, depth + 1);
      } else finish(m);
      chain.pop();
    }
  };
  const finish = (last: number): void => {
    const turn = J.turn(entry, last);
    const a = arrowOf(turn);
    const kind =
      own[0] && (turn === TURN_LEFT || turn === TURN_BACK)
        ? LEFT
        : own[1] && turn === TURN_RIGHT
          ? RIGHT
          : MAIN;
    for (let lane = carLane0(net, L, l); lane < L.lanes[l]!; lane++)
      if (M.allows(l, lane, a)) out[kind].push(trace(L, J, path, chain, lane));
  };
  go(l, 0);
  return out;
}

const pt = new Float64Array(5);

/** The way along `chain` from the stop line of its first link in `lane`. */
function trace(L: Links, J: Junctions, path: TurnPath, chain: readonly number[], lane: number): Way {
  const pts: number[] = [];
  const first = chain[0]!;
  let out = 0;
  let latIn = path.laneLat(first, lane, L.length[first]!);
  let prev = -1;
  for (let q = 0; q < chain.length; q++) {
    const l = chain[q]!;
    const next = chain[q + 1] ?? -1;
    const len = L.length[l]!;
    const s0 = q === 0 ? Math.max(0, len - J.stopBack[l]!) : 0;
    const end = next < 0 ? Math.min(len, OUT_M) : len;
    const into = next >= 0 ? path.laneInto(l, next, lane) : lane;
    for (let s = s0; s < end; s += STEP_M) {
      path.point(l, s, path.laneLat(l, lane, s), lane, latIn, 0, prev, next, pt);
      pts.push(pt[0]!, pt[2]!, pt[3]!);
      if (next >= 0 || s < path.turnOut(l) + 3) out = pts.length / 3;
    }
    latIn = path.laneLat(l, lane, len);
    prev = l;
    if (next >= 0) lane = into;
  }
  return way(pts, out, chain[chain.length - 1]!, lane);
}
