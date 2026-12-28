// Two lanes of one approach turning into the same lane of the next link (user item 7, 2026-12-03):
// the junction lets the same approach go together (junctions.compatible), so both lane leaders used to
// drive into the turn side by side and meet in it. Now they zip: the one behind follows the other.
// Vehicles also keep to the lane of their turn before a junction (turnLane): right turns from the kerb
// lane, left turns from the innermost car lane; lanes used to be kept from the link's entry whatever the
// turn, and a left turner from the kerb lane cut across a right turner beside it.
import type { NetworkData } from '../data/network';
import { isUnitKind, KIND } from '../kinds';
import { type Junctions, TURN_BACK, TURN_LEFT, TURN_RIGHT, TURN_STRAIGHT } from './junctions';
import type { Links } from './links';
import type { Vehicles } from './vehicles';
import { carLane0, type TrafficWindow } from './window';

/**
 * The lane of link n a vehicle in lane `lane` of link l enters (advance() and the stop-line checks
 * agree). Lanes count from the centre line (0) to the kerb (lanes − 1). Turning right onto n: its
 * kerb lane; a road of several lanes is joined on the right and the fast lane is reached by a lane
 * change (user 2026-12-17: cars from a side road took the fast lane, and it stopped for them).
 * Turning left: its inner lane, the near one. Straight on: where several links join n side by side
 * and their lanes add up to n's (a road of two lanes and a slip road of one into three), each keeps
 * its place across the road: the slip road on the right takes the kerb lane (it took the inner one,
 * crossing the road's own lanes, user 2026-12-17). Otherwise the same lane counted from the kerb, so
 * a lane added on the left is the fast lane and a lane ending on the left merges right.
 */
export function targetLane(
  net: NetworkData,
  L: Links,
  J: Junctions,
  l: number,
  n: number,
  lane: number,
): number {
  const hi = L.lanes[n]! - 1;
  const lo = carLane0(net, L, n);
  if (hi <= lo) return Math.max(hi, lo);
  // into a roundabout side by side, the outer lane into the outer one, and round it in the same lane
  if (L.round[n]! >= 0) return Math.max(Math.min(hi - (L.lanes[l]! - 1 - lane), hi), lo);
  const t = mainRoad(L, l, n) ? TURN_STRAIGHT : J.turn(l, n);
  if (t === TURN_RIGHT) return hi;
  if (t !== TURN_STRAIGHT) return lo;
  const left = joinLeft(L, J, l, n, hi - lo + 1);
  if (left >= 0) return Math.min(lo + left + lane, hi);
  return Math.max(Math.min(hi - (L.lanes[l]! - 1 - lane), hi), lo);
}

/**
 * Links joining n side by side whose lanes all find a place on n (`room` lanes): the lanes to the
 * left of l's own there; −1 where l joins nothing beside another, or there is no room for all.
 */
export function joinLeft(L: Links, J: Junctions, l: number, n: number, room: number): number {
  const node = L.from[n]!;
  const own = J.sideOf(n, l);
  let left = 0;
  let total = L.lanes[l]!;
  for (let k = L.inStart[node]!; k < L.inStart[node + 1]!; k++) {
    const m = L.inList[k]!;
    if (m === l || (m ^ 1) === n || !L.valid[m] || J.turn(m, n) !== TURN_STRAIGHT) continue;
    total += L.lanes[m]!;
    if (J.sideOf(n, m) < own) left += L.lanes[m]!;
  }
  return total > L.lanes[l]! && total <= room ? left : -1;
}

/**
 * True if n is the main road's own way on from l through a bend at a junction: of l's class, with
 * several lanes, while every other way on is a smaller road. Its lanes then go on side by side, as on
 * a straight road. The bend counted as a turn, so both lanes squeezed into one before it: one lane
 * waited for the other at every such bend (user 2026-12-22: "whenever two lane road shares only one
 * path ... one lane waits until the other lane is free").
 */
export function mainRoad(L: Links, l: number, n: number): boolean {
  if (L.lanes[l]! < 2 || L.lanes[n]! < 2 || L.cls[n] !== L.cls[l]) return false;
  const b = L.to[l]!;
  for (let k = L.outStart[b]!; k < L.outStart[b + 1]!; k++) {
    const m = L.outList[k]!;
    if (m === n || m === (l ^ 1) || !L.valid[m]) continue;
    if (L.cls[m]! <= L.cls[l]!) return false;
  }
  return true;
}

/** Vehicle j stands and will for long, no queue: a unit, a crashed car, one the police check, a bin lorry at its bins. */
export function standsLong(V: Vehicles, j: number): boolean {
  if (V.hold[j] === Infinity || V.v[j]! > 0.3) return false;
  const kind = V.kind[j]!;
  return kind === KIND.garbage || V.crash[j]! > 0 || !Number.isNaN(V.standLat[j]!) || isUnitKind(kind);
}

/** Somebody held (a check by the police, a crash, bins being emptied) this far ahead in a lane keeps others out of it (m). */
const HELD_AHEAD_M = 70;

/** A held vehicle stands in `lane` of link l ahead of s: nobody changes into that lane behind it. */
export function heldInLane(L: Links, V: Vehicles, l: number, lane: number, s: number): boolean {
  const key = L.laneBase[l]! + lane;
  for (let r = V.laneStart[key]!; r < V.laneEnd[key]!; r++) {
    const j = V.order[r]!;
    if (!V.alive[j] || V.link[j] !== l || !standsLong(V, j)) continue;
    const d = V.s[j]! - s;
    if (d > 0 && d < HELD_AHEAD_M) return true;
  }
  return false;
}

/** A leader slower than this share of the vehicle's own desired speed, this close (m), is passed. */
const PASS_SLOW = 0.75;
const PASS_GAP_M = 30;
/** Back to the lane on its right once that lane is free this far ahead and behind (m). */
const KEEP_RIGHT_M = 45;

/**
 * Lane of a vehicle between junctions on a road of several lanes (its turn is not chosen yet): it
 * passes a slow vehicle close ahead (`lead`, −1 none) on the left where there is room, and keeps
 * right otherwise, as drivers do: the fast lane is for passing.
 */
export function freeLane(
  net: NetworkData,
  L: Links,
  V: Vehicles,
  win: TrafficWindow,
  i: number,
  l: number,
  lead: number,
): number {
  const lane = V.lane[i]!;
  const hi = L.lanes[l]! - 1;
  const lo = carLane0(net, L, l);
  if (hi <= lo) return lane;
  const s = V.s[i]!;
  const len = V.len[i]!;
  if (
    lane > lo &&
    lead >= 0 &&
    V.s[lead]! - V.len[lead]! - s < PASS_GAP_M &&
    V.v[lead]! < PASS_SLOW * L.speed[l]! * V.v0f[i]! &&
    win.roomAt(V, l, lane - 1, s, len, len + 8)
  )
    return lane - 1;
  if (lane < hi && win.roomAt(V, l, lane + 1, s, len, KEEP_RIGHT_M) && !heldInLane(L, V, l, lane + 1, s))
    return lane + 1;
  return lane;
}

/**
 * Lane leader i on link l, turning onto n: the leader of another lane of l bound for the same lane of
 * n and ahead of i (ties: the lower index), or -1. `o` is the vehicles' lane order.
 */
export function mergeLeader(
  net: NetworkData,
  L: Links,
  J: Junctions,
  V: Vehicles,
  l: number,
  i: number,
  n: number,
): number {
  const lanes = L.lanes[l]!;
  if (lanes < 2) return -1;
  const into = targetLane(net, L, J, l, n, V.lane[i]!);
  const si = V.s[i]!;
  let best = -1;
  for (let k = 0; k < lanes; k++) {
    if (k === V.lane[i]) continue;
    const key = L.laneBase[l]! + k;
    const end = V.laneEnd[key]!;
    if (end <= V.laneStart[key]!) continue;
    const j = V.order[end - 1]!;
    if (V.next[j] !== n || targetLane(net, L, J, l, n, k) !== into) continue;
    const sj = V.s[j]!;
    if (sj < si || (sj === si && j > i)) continue;
    if (best < 0 || sj < V.s[best]!) best = j;
  }
  return best;
}

/**
 * The lane of link l a vehicle in `lane` should be in for its turn onto n at l's end (only before a
 * junction): the kerb lane (highest index) for a right turn, the innermost car lane for a left turn
 * or U-turn, its own lane otherwise. `turn`: the movement through the whole junction (entry.ts).
 */
export function turnLane(
  net: NetworkData,
  L: Links,
  J: Junctions,
  l: number,
  n: number,
  lane: number,
  turn = J.isJunction[L.to[l]!] ? J.turn(l, n) : TURN_STRAIGHT,
): number {
  const lo = carLane0(net, L, l);
  const hi = L.lanes[l]! - 1;
  if (hi <= lo || L.round[n]! >= 0 || mainRoad(L, l, n)) return Math.max(lane, lo);
  if (L.round[l]! >= 0) return hi; // (out of a roundabout only from the outer lane)
  const t = turn;
  if (t === TURN_RIGHT) return hi;
  if (t === TURN_LEFT || t === TURN_BACK) return lo;
  return Math.max(lane, lo);
}
