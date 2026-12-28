// A vehicle moves to its turn lane, and past its link's end onto the next link or out at a sink
// (split out of stepper.ts, 2026-12-18).
import type { SimWorld } from '../world';
import { IDM } from './idm';
import { LANE_W } from './links';
import { carLane0 } from './lanes0';
import { heldInLane, targetLane, turnLane } from './merge';
import { arrowOf } from './movements';
import type { StepCtx } from './stepper';

/** The stepper's per-lane entry marks (advance() lets one vehicle into a lane per substep). */
export interface EntryState {
  readonly t: number;
  readonly substep: number;
  /** Per lane key: the substep in which a vehicle last entered it. */
  readonly entered: Int32Array;
  /** ... and that vehicle (see stepper.ts). */
  readonly enteredBy: Int32Array;
}

/** Vehicle i on link l moves to the lane of its movement `turn` through the junction (n next), if that lane has room beside it. */
export function toTurnLane(c: StepCtx, i: number, l: number, n: number, turn: number): void {
  const V = c.V;
  const lo = carLane0(c.net, c.L, l);
  // the lane its arrow is painted on, else the kerb or the inner lane (merge.ts)
  const marked = c.M.laneFor(l, V.lane[i]!, arrowOf(turn), lo);
  const want = marked >= 0 ? marked : turnLane(c.net, c.L, c.J, l, n, V.lane[i]!, turn);
  if (want === V.lane[i]) return;
  // one lane at a time, towards the wanted one
  const step = want > V.lane[i]! ? V.lane[i]! + 1 : V.lane[i]! - 1;
  if (!c.win.roomAt(V, l, step, V.s[i]!, V.len[i]!, V.len[i]! + 2)) return;
  // (not in behind somebody who stands there for long: past that one first)
  if (!heldInLane(c.L, V, l, step, V.s[i]!)) V.lane[i] = step;
}

/** Past the end of its link: onto the chosen next link, or out at a sink. */
export function advance(c: StepCtx, w: SimWorld, st: EntryState, i: number): void {
  const L = c.L;
  const V = c.V;
  const net = c.net;
  const l = V.link[i]!;
  let n = V.next[i]!;
  if (n === -1) n = c.win.nextOf(w, V, i, l, c.entry.hour);
  if (n < 0) {
    // natural sink: the network edge, or a dead-end service road (garage, courtyard)
    // any other dead end (a street turning into a pedestrian zone, a courtyard gate): the car turns
    // in there and fades; it used to stand at the end for minutes with a queue behind it (user
    // 2026-12-09: vehicles stopped at random places and waited for a long time)
    c.counters.despawnSink++;
    c.remove(w, i, true);
    return;
  }
  // merging into the same lane from two links (or two lanes into one): only one per substep, and
  // only with room behind the lane's last vehicle; otherwise wait at the stop line
  const lane = targetLane(net, L, c.J, l, n, V.lane[i]!);
  const nk = L.laneBase[n]! + lane;
  const tail = V.laneEnd[nk]! > V.laneStart[nk]! ? V.order[V.laneStart[nk]!]! : -1;
  const over = V.s[i]! - L.length[l]!;
  const last = st.enteredBy[nk]!;
  // (a unit on a call goes where its own line is free: ways.ts)
  const blocked =
    !V.blue[i] &&
    (st.entered[nk] === st.substep ||
      (tail >= 0 && V.alive[tail] && V.link[tail] === n && V.s[tail]! - V.len[tail]! - over < IDM.s0 * 0.5) ||
      (last >= 0 &&
        last !== i &&
        V.alive[last] &&
        V.link[last] === n &&
        V.lane[last] === lane &&
        V.s[last]! - V.len[last]! - over < IDM.s0 * 0.5));
  if (blocked) {
    // (behind one that has just driven in and moves on: at its speed, not dead)
    const f = st.entered[nk] === st.substep ? st.enteredBy[nk]! : last >= 0 && last !== i ? last : tail;
    V.s[i] = L.length[l]!;
    V.v[i] = f >= 0 && V.alive[f] && V.link[f] === n ? Math.min(V.v[i]!, V.v[f]!) : 0;
    return;
  }
  goOnto(c, w, st, i, n, lane, over);
}

/** Vehicle i's front is `over` m past the end of its link: it is on link n now, in `lane`. */
export function goOnto(
  c: StepCtx,
  w: SimWorld,
  st: EntryState,
  i: number,
  n: number,
  lane: number,
  over: number,
): void {
  const L = c.L;
  const V = c.V;
  const l = V.link[i]!;
  const nk = L.laneBase[n]! + lane;
  st.entered[nk] = st.substep;
  st.enteredBy[nk] = i;
  c.row.entered(i, l, n, st.t);
  c.win.loops.passed(V, i, l, n);
  V.prev[i] = l;
  V.obs[i] = Infinity;
  V.s[i] = over;
  V.link[i] = n;
  V.lane[i] = lane;
  // the turn curve (path.ts) ends on the new lane: a car from a one-way street, whose lanes are
  // centred on its line, used to keep its offset and drive on the oncoming side of the two-way
  // street after it until it had eased across (user 2026-12-17: they met the oncoming cars there)
  V.latIn[i] = V.lat[i]!;
  V.lat[i] = Number.isNaN(V.latNext[i]!) ? L.offset0[n]! + lane * LANE_W : V.latNext[i]!;
  V.latNext[i] = NaN;
  V.next[i] = V.next2[i]!;
  V.next2[i] = V.next3[i]!;
  V.next3[i] = -1;
  V.asked[i] = 255;
  // through a junction of several nodes it remembers the way it came in by (turns.ts)
  V.ent[i] = c.M.passing[n] ? (c.M.passing[l] && V.ent[i]! >= 0 ? V.ent[i]! : l) : -1;
  V.hint[i] = 0;
  V.wait[i] = 0;
  const P = c.parking;
  if (P && lane === L.lanes[n]! - 1)
    V.park[i] = P.choose(w, V.kind[i]!, n, over, c.entry.hour, c.win.mix.stopFactor);
  if (V.park[i]! >= 0) c.kerbs?.take(w, i);
}
