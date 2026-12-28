// Where the police lead a vehicle to check it (fix-up of M9 round 1, point 2): along the way it would drive anyhow, the
// place where the two of them block the street least. A free strip of kerb first, then the kerb lane of a wide street,
// then a quiet street; never in a junction, on a zebra, on rails, at a stop, in a tunnel or where a street is closed.
import { EDGE_TUNNEL, type NetworkData } from '../data/network';
import type { SimWorld } from '../world';
import { LANE_W, linkPoint, type Links } from './links';
import { carLane0 } from './lanes0';
import { rightKerb } from './carriageway';
import type { Parking } from './parking';
import type { Vehicles } from './vehicles';
import type { TrafficWindow } from './window';

/** Looked for this far ahead (m), in steps of so much (m); over so many links at most. */
const FAR_M = 700;
const STEP_M = 4;
const MOST_LINKS = 40;
/** Clear of the junction it comes from and of the one ahead (m). */
const FROM_NODE_M = 10;
const TO_NODE_M = 14;
/** The police car stands this far behind (m), and takes this much itself. */
export const BEHIND_M = 6;
const POLICE_LEN_M = 5;
/** Free kerb kept before and behind the two (m). */
const END_M = 2;
/** What a place costs, in metres of driving on: on the kerb lane, in the only lane of a two-way and of a one-way street. */
const LANE_COST = 90;
const NARROW_COST = 260;
const ONE_WAY_COST = 700;
/** ... and more on a big street than on a quiet one, for every class. */
const BIG_COST = 45;
/** ... and where the queue behind would soon reach a junction, or the one ahead is near, for every metre short of this. */
const CLEAR_M = 60;
const CLEAR_COST = 3;
/** Beside a kerb without parked cars it stands this far from it (m). */
const KERB_GAP_M = 0.35;

export interface StopPlace {
  l: number;
  /** Its front (m along l), and how far right of the street's line its middle stands. */
  s: number;
  lat: number;
  /** The links from where it is to there, both included. */
  way: number[];
  /** Kerb spaces they stand on (first and one past the last), or none. */
  k0: number;
  k1: number;
  cost: number;
}

export interface PlaceGround {
  readonly net: NetworkData;
  readonly L: Links;
  parking: Parking | null;
  /** Inside a junction. */
  inside(l: number): boolean;
  /** Something nobody may stand on at (x, z): rails, a stop. */
  barred: ((x: number, z: number) => boolean) | null;
  /** A zebra on link l between s0 and s1. */
  zebra: ((l: number, s0: number, s1: number) => boolean) | null;
}

const pt = new Float64Array(6);

/** The best place for vehicle i (length len, width wid) within reach, or null. */
export function findPlace(
  g: PlaceGround,
  w: SimWorld,
  V: Vehicles,
  win: TrafficWindow,
  i: number,
  len: number,
  wid: number,
  hour: number,
): StopPlace | null {
  const { L } = g;
  const chosen = [V.next[i]!, V.next2[i]!, V.next3[i]!];
  const way: number[] = [];
  let l = V.link[i]!;
  let from = V.ent[i]!;
  // (it brakes gently)
  let s0 = V.s[i]! + (V.v[i]! * V.v[i]!) / 2 + 6;
  let gone = -V.s[i]!;
  let best: StopPlace | null = null;
  const all = len + BEHIND_M + POLICE_LEN_M + END_M;
  for (let q = 0; q < MOST_LINKS && gone < FAR_M; q++) {
    way.push(l);
    if (!g.inside(l) && L.round[l]! < 0 && !(win.dead[l]! & 14)) {
      // (and out of an inner lane it needs some way to the kerb)
      const lo = Math.max(
        s0,
        FROM_NODE_M + all,
        l === V.link[i] ? s0 + 18 * (L.lanes[l]! - 1 - V.lane[i]!) : 0,
      );
      const hi = L.length[l]! - TO_NODE_M;
      for (let s = lo; s <= hi; s += STEP_M) {
        if (best && gone + s > best.cost) break;
        const p = at(g, l, s, s - all, wid, gone + s);
        if (p && (!best || p.cost < best.cost)) best = { ...p, way: way.slice() };
      }
    }
    gone += L.length[l]!;
    if (best && gone > best.cost) break;
    let n = chosen[q] ?? -1;
    if (n < 0) n = win.foresee(w, V, i, l, from, hour);
    if (n < 0 || way.includes(n)) break;
    from = l;
    l = n;
    s0 = 0;
  }
  return best;
}

/** What it costs to stand on link l from s1 up to s, `far` m from here; null: not there. */
function at(
  g: PlaceGround,
  l: number,
  s: number,
  s1: number,
  wid: number,
  far: number,
): Omit<StopPlace, 'way'> | null {
  const { net, L, parking: P } = g;
  if (net.edgeFlags[l >> 1]! & EDGE_TUNNEL) return null;
  if (g.zebra?.(l, s1 - 1, s + 5)) return null;
  const kerb = L.lanes[l]! - 1;
  const lanes = kerb - carLane0(net, L, l) + 1;
  const lane = L.offset0[l]! + kerb * LANE_W;
  let lat = Math.max(lane, rightKerb(L, l) - wid / 2 - KERB_GAP_M);
  let cost = lanes >= 2 ? LANE_COST : L.valid[l ^ 1] ? NARROW_COST : ONE_WAY_COST;
  let [k0, k1] = [-1, -1];
  if (P) {
    const [a, b] = [P.spStart[l]!, P.spStart[l + 1]!];
    let first = -1;
    let last = -1;
    let free = true;
    for (let k = a; k < b; k++) {
      if (P.spS[k]! < s1 - 3 || P.spS[k]! > s + 3) continue;
      if (first < 0) first = k;
      last = k;
      if (P.spSlot[k] !== -1) free = false;
    }
    // the whole strip is kerb where cars park, and nobody does: out of the way of all
    if (first >= 0 && free && P.spS[first]! < s1 + 5 && P.spS[last]! > s - 5) {
      let whole = true;
      for (let k = first; k < last; k++) if (P.spS[k + 1]! - P.spS[k]! > 9) whole = false;
      if (whole) {
        [k0, k1] = [first, last + 1];
        lat = P.kerbLat(l) - Math.max(0, wid / 2 - 0.95);
        cost = 0;
      }
    } else if (first >= 0 && !free) lat = lane; // (beside parked cars it stays in its lane)
  }
  if (cost) {
    const room = Math.max(0, CLEAR_M - s1) + Math.max(0, CLEAR_M - (L.length[l]! - s));
    cost += BIG_COST * Math.max(0, 7 - L.cls[l]!) + CLEAR_COST * room;
  }
  if (g.barred)
    for (let d = s1; d <= s; d += 3) {
      linkPoint(net, L, l, d, lat - wid / 4, 0, pt);
      if (g.barred(pt[0]!, pt[2]!)) return null;
    }
  return { l, s, lat, k0, k1, cost: cost + far };
}
