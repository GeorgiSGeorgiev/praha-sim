// Two lanes of one approach turning into the same lane of the next link (user item 7, 2026-12-03):
// the junction lets the same approach go together (junctions.compatible), so both lane leaders used to
// drive into the turn side by side and meet in it. Now they zip: the one behind follows the other.
// Vehicles also keep to the lane of their turn before a junction (turnLane): right turns from the kerb
// lane, left turns from the innermost car lane; lanes used to be kept from the link's entry whatever the
// turn, and a left turner from the kerb lane cut across a right turner beside it.
import type { NetworkData } from '../data/network';
import { type Junctions, TURN_BACK, TURN_LEFT, TURN_RIGHT } from './junctions';
import type { Links } from './links';
import type { Vehicles } from './vehicles';
import { carLane0 } from './window';

/** The lane of link n a vehicle in lane `lane` enters (advance() and the stop-line checks agree). */
export function targetLane(net: NetworkData, L: Links, n: number, lane: number): number {
  return Math.max(Math.min(lane, L.lanes[n]! - 1), carLane0(net, L, n));
}

/**
 * Lane leader i on link l, turning onto n: the leader of another lane of l bound for the same lane of
 * n and ahead of i (ties: the lower index), or -1. `o` is the vehicles' lane order.
 */
export function mergeLeader(
  net: NetworkData,
  L: Links,
  V: Vehicles,
  l: number,
  i: number,
  n: number,
): number {
  const lanes = L.lanes[l]!;
  if (lanes < 2) return -1;
  const into = targetLane(net, L, n, V.lane[i]!);
  const si = V.s[i]!;
  let best = -1;
  for (let k = 0; k < lanes; k++) {
    if (k === V.lane[i]) continue;
    const key = L.laneBase[l]! + k;
    const end = V.laneStart[key + 1]!;
    if (end <= V.laneStart[key]!) continue;
    const j = V.order[end - 1]!;
    if (V.next[j] !== n || targetLane(net, L, n, k) !== into) continue;
    const sj = V.s[j]!;
    if (sj < si || (sj === si && j > i)) continue;
    if (best < 0 || sj < V.s[best]!) best = j;
  }
  return best;
}

/**
 * The lane of link l a vehicle in `lane` should be in for its turn onto n at l's end (only before a
 * junction): the kerb lane (highest index) for a right turn, the innermost car lane for a left turn
 * or U-turn, its own lane otherwise.
 */
export function turnLane(
  net: NetworkData,
  L: Links,
  J: Junctions,
  l: number,
  n: number,
  lane: number,
): number {
  const lo = carLane0(net, L, l);
  const hi = L.lanes[l]! - 1;
  if (hi <= lo || !J.isJunction[L.to[l]!]) return lane;
  const t = J.turn(l, n);
  if (t === TURN_RIGHT) return hi;
  if (t === TURN_LEFT || t === TURN_BACK) return lo;
  return Math.max(lane, lo);
}
