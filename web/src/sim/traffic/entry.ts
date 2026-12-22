// Entering a junction (split out of traffic/index.ts): the movement a vehicle makes through it, room
// beyond a junction of several nodes, and a tram or bus standing where the vehicle would drive in.
import type { NetworkData } from '../data/network';
import type { SimWorld } from '../world';
import { IDM } from './idm';
import { TURN_STRAIGHT, type Junctions } from './junctions';
import { LANE_W, linkPoint, segLevel, type Links } from './links';
import type { Movements } from './movements';
import { targetLane } from './merge';
import type { Vehicles } from './vehicles';
import type { TrafficWindow } from './window';

/**
 * Agent slot of what `roomBeyond` or `transitAtStart` last found in the way (-1 none): a vehicle
 * waiting for room names it as its blocker, so a ring of such waits is seen (traffic/deadlock.ts).
 */
export const boxBlock = { slot: -1 };

export interface EntryCtx {
  net: NetworkData;
  L: Links;
  V: Vehicles;
  J: Junctions;
  M: Movements;
  win: TrafficWindow;
  hour: number;
}

/**
 * Room for vehicle i past a junction it is about to enter through the link `n` inside it (a Prague
 * junction is often several nodes joined by short links): the link after `n`, chosen now, must have
 * room for its whole body behind a slow last vehicle. Without it a car entered with room on the short
 * inner link and stood inside the junction, holding up every crossing flow (user 2026-12-09).
 */
export function roomBeyond(c: EntryCtx, w: SimWorld, i: number, n: number): boolean {
  const { L, V, net } = c;
  if (!c.J.internal(n) && !c.M.passing[n]) return true;
  // a vehicle standing on the inner link itself is in the way too
  const ln = targetLane(net, L, c.J, V.link[i]!, n, V.lane[i]!);
  const nk = L.laneBase[n]! + ln;
  if (V.laneStart[nk + 1]! > V.laneStart[nk]!) {
    const j = V.order[V.laneStart[nk]!]!;
    if (V.v[j]! < 2) {
      boxBlock.slot = V.slot[j]!;
      return false;
    }
  }
  if (V.next2[i] === -1) V.next2[i] = c.win.nextOf(w, V, i, n, c.hour);
  const m = V.next2[i]!;
  if (m < 0) return true;
  const mk = L.laneBase[m]! + targetLane(net, L, c.J, n, m, ln);
  if (V.laneStart[mk + 1]! <= V.laneStart[mk]!) return true;
  const j = V.order[V.laneStart[mk]!]!;
  const room = V.s[j]! - V.len[j]!;
  if (V.v[j]! >= 2 || room >= V.len[i]! + IDM.s0) return true;
  boxBlock.slot = V.slot[j]!;
  return false;
}

/**
 * The movement vehicle i makes at the junction ahead (TURN_*; TURN_STRAIGHT unknown). Through a
 * junction of several nodes it is judged from the link it leaves the junction by.
 */
export function overallTurn(c: EntryCtx, w: SimWorld, i: number, l: number): number {
  const { V, J } = c;
  const P = c.M.passing;
  let m = V.next[i]!;
  if (m < 0) return TURN_STRAIGHT;
  if (P[m]) {
    if (V.next2[i] === -1) V.next2[i] = c.win.nextOf(w, V, i, m, c.hour);
    if (V.next2[i]! >= 0) {
      m = V.next2[i]!;
      if (P[m]) {
        if (V.next3[i] === -1) V.next3[i] = c.win.nextOf(w, V, i, m, c.hour);
        if (V.next3[i]! >= 0) m = V.next3[i]!;
      }
    }
  }
  const g = c.M.gate[l]!;
  return J.turn(g >= 0 ? g : l, m);
}

/**
 * A tram, bus or train body lies on the first `need` metres of lane `lane` of link n: a car turning
 * in there would drive into it (cars ended up inside trams standing just past a junction, user
 * 2026-12-09). `pt` is scratch.
 */
export function transitAtStart(
  w: SimWorld,
  net: NetworkData,
  L: Links,
  n: number,
  lane: number,
  need: number,
  pt: Float64Array,
): boolean {
  linkPoint(net, L, n, 0, L.offset0[n]! + lane * LANE_W, 0, pt);
  const h = pt[3]!;
  const back = 2;
  const x = pt[0]! - Math.cos(h) * back;
  const z = pt[2]! - Math.sin(h) * back;
  if (w.obstacles.ahead(x, z, h, need + back, 0.9, 2, -2, -1, -1, -1, segLevel(net, n, 0)) >= need + back)
    return false;
  boxBlock.slot = w.obstacles.found;
  return true;
}
