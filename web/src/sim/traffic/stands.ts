// Where each unit stands at a call scene (M6b Part 2, user 2026-12-18: "the police can block the fire
// engine"; engines "must not block each other"). Every unit used to stop 12 m behind the scene's point,
// each one queued behind the one before: a police car that came first stood in the engines' way. Now
// each unit gets its own stand as it nears the scene, on whichever side it comes from (the scene's link
// or its reverse): the first to come takes the stand furthest on, so the later ones stop behind it and
// never behind a parked unit they must pass; the police stand beyond the scene, where they close the
// street's far side, so they are never between the engines and the fire. (On a short street the stands
// begin at its end: they were all cut to that one spot, and the units queued behind each other.) A unit
// stands at the kerb on the building's side of the street (user 2026-12-22: "the fire engine parks too
// far away"), the opposite one too: the street is closed.
import type { NetworkData } from '../data/network';
import { aimStretch, MONITOR_M } from '../events/fire-aim';
import { KIND, laneLength } from '../kinds';
import type { SimWorld } from '../world';
import { LANE_W, linkPoint, segLevel, type Links } from './links';
import type { Site, Unit } from './scene-types';
import { sideOf } from './sides';
import type { Vehicles } from './vehicles';

/** Stands of engines, ladders and ambulances by order of arrival (m from the scene's point, + is on). */
export const STANDS_M = [14, 2, -10, -22, -34, -46];
/** Clear road between two units standing in the street (m): room for the crew and their gear. */
export const STAND_GAP_M = 3;
/** The first unit goes on at most this much further so that those behind it have room on a short street (m). */
const MAKE_ROOM_M = 25;
/** The police stand this far on beyond the scene, an ambulance too (m); once an engine stands there, behind. */
const POLICE_M = 38;
const AMBULANCE_M = 27;
const BEHIND_M = -32;
/** Stands tried by an engine or a ladder at a burning building: from, to, every (m from the scene's point). */
const TRY_FROM_M = 24;
const TRY_TO_M = -48;
const TRY_STEP_M = 4;
/** Water and a ladder reach this far (m); stands nearer than this to the facade are all as good (m). */
const WATER_M = 45;
const LADDER_M = 27;
const NEAR_ENOUGH_M = 11;
/** Metres of facade distance a stand is worth less: per metre further back, and beyond a unit that stands. */
const BACK_COST = 0.12;
const PASS_COST = 14;
/** A unit takes its stand once it is this close to it on the scene's link (m). */
export const STAND_NEAR_M = 30;

/**
 * The s on link `l` where unit u's front stops at site sc (the scene, or a side of it), or NaN when l is
 * neither the scene's link nor its reverse. `mates` are the scene's units: the stand keeps STAND_GAP_M
 * from the body of every one that stands, or is about to stand, in this street, whichever way it came
 * (user 2026-12-22: "when the police arrived, it crashed into the fire engine"). It is asked for again
 * until the unit stands: one ahead may have stopped short of its own stand.
 */
export function standOn(
  w: SimWorld,
  net: NetworkData,
  L: Links,
  V: Vehicles,
  sc: Site,
  mates: readonly Unit[],
  u: Unit,
  l: number,
  len: number,
): number {
  const side = l === sc.l ? 0 : l === (sc.l ^ 1) ? 1 : -1;
  if (side < 0) return NaN;
  const ll = L.length[l]!;
  const at = side === 0 ? sc.s : ll - sc.s;
  if (u.stand === undefined) {
    // the first to come goes furthest on; the police pass on beyond the scene while nobody stands there
    let first = true;
    let behind = len;
    for (const m of mates) {
      if (m === u || (m.site ?? sc) !== (u.site ?? sc)) continue;
      if (m.vi >= 0 && V.alive[m.vi] && V.hold[m.vi] !== Infinity) first = false;
      else if (Number.isNaN(m.arrived)) behind += laneLength(m.kind) + STAND_GAP_M;
    }
    const want = at + STANDS_M[0]!;
    const best = sc.fire ? fireStand(w, net, L, V, sc, mates, u, l, at, len) : NaN;
    if (!Number.isNaN(best)) u.stand = best;
    else if (u.kind === KIND.police || (sc.fire && u.kind === KIND.ambulance))
      u.stand = !first ? BEHIND_M : u.kind === KIND.police ? POLICE_M : AMBULANCE_M;
    else u.stand = Math.min(Math.max(want, behind), want + MAKE_ROOM_M) - at;
  }
  let s = Math.min(at + u.stand, ll - 2);
  // back until its body is clear of the others' (each pass clears at least one of them)
  for (let k = 0; k <= mates.length; k++) {
    let moved = false;
    for (const m of mates) {
      const j = m.vi;
      if (m === u || j < 0 || !V.alive[j] || V.link[j]! >> 1 !== l >> 1 || V.hold[j] === Infinity) continue;
      const front = V.v[j]! < 0.3 && !Number.isNaN(m.arrived) ? V.s[j]! : Math.max(V.hold[j]!, V.s[j]!);
      // its body along l
      const a = V.link[j] === l ? front - V.len[j]! : ll - front;
      if (s > a - STAND_GAP_M && s - len < a + V.len[j]! + STAND_GAP_M) {
        s = a - STAND_GAP_M - 0.01;
        moved = true;
      }
    }
    if (!moved) break;
  }
  return Math.max(s, 1);
}

/** The police let the engines go first at a fire until one is this late (s; estimate). */
const LATE_S = 45;
/** Once they need not wait any more they are due this soon (s). */
const THEN_S = 15;

/**
 * At a fire the engines and the ladder come into the street first: the police (or the ambulance) keep back
 * until the first of those stands there. A police car that came first stood in a one-way street with the traffic queued
 * behind it, and the engines at the end of that queue (user 2026-12-22: "not aggressive enough").
 */
export function afterEngines(sc: Site, mates: readonly Unit[], u: Unit, t: number): boolean {
  if (!sc.fire || (u.kind !== KIND.police && u.kind !== KIND.ambulance)) return false;
  let wait = false;
  for (const m of mates) {
    if (m.site || m.gone || (m.kind !== KIND.fireEngine && m.kind !== KIND.ladder)) continue;
    if (!Number.isNaN(m.arrived)) return false;
    if (t <= m.due + LATE_S) wait = true;
  }
  if (wait) u.due = Math.max(u.due, t + THEN_S);
  return wait;
}

const pt = new Float64Array(5);
const AIM = new Float64Array(4);

/** Distance (m) from a unit at (x, z) to the part of the burning building its water (or ladder) reaches. */
export function waterFrom(w: SimWorld, sc: Site, kind: number, x: number, z: number): number {
  const c = sc.fire;
  if (!c?.outline || c.building === undefined) return Infinity;
  const ladder = kind === KIND.ladder;
  const reach = ladder ? LADDER_M : WATER_M;
  return aimStretch(w.buildings, c.outline, c.building, c.height!, x, MONITOR_M, z, reach, AIM, ladder);
}

/** On its way past the fire a unit whose water reaches this far (m) from where it could stop stands there. */
const PASSING_M = 26;
/** ... on a street at least this long (m), stopping this gently (m/s²). */
const PASSING_LINK_M = 25;
const BRAKE = 2;

/**
 * A place of its own for unit u, driving past the burning building in another street than its scene's: it
 * stops there. An engine passed 20 m from the fire on the other carriageway, went on to turn round and stood
 * in the queue of the scene's own (user 2026-12-22, (1200, -300)). Null: it goes on.
 */
export function passingSite(
  w: SimWorld,
  net: NetworkData,
  L: Links,
  V: Vehicles,
  sc: Site,
  u: Unit,
): Site | null {
  const c = sc.fire;
  const i = u.vi;
  if (!c || (u.kind !== KIND.fireEngine && u.kind !== KIND.ladder)) return null;
  const l = V.link[i]!;
  if (l >> 1 === sc.l >> 1 || (V.next[i]! >= 0 && V.next[i]! >> 1 === sc.l >> 1)) return null;
  const ll = L.length[l]!;
  const s = V.s[i]! + (V.v[i]! * V.v[i]!) / (2 * BRAKE) + 2;
  if (ll < PASSING_LINK_M || s > ll - 2) return null;
  linkPoint(net, L, l, Math.max(s - V.len[i]! / 2, 0), L.offset0[l]!, 0, pt);
  const x = pt[0]!;
  const z = pt[2]!;
  if (segLevel(net, l, pt[4]!) !== 0 || waterFrom(w, sc, u.kind, x, z) > PASSING_M) return null;
  const at: Site = { l, s, x, z, fire: c };
  at.side = sideOf(net, L, at, c.x, c.z);
  return at;
}

/**
 * The stand (m from the scene's point along l) from which unit u's water reaches the burning building past
 * the others: the nearest to the facade, among equals the one furthest on, clear of the units that stand
 * there already. NaN: none, or not a unit that sprays (user 2026-12-22: "often the fire engines park too
 * far away", "the water stream gets through another building").
 */
function fireStand(
  w: SimWorld,
  net: NetworkData,
  L: Links,
  V: Vehicles,
  sc: Site,
  mates: readonly Unit[],
  u: Unit,
  l: number,
  at: number,
  len: number,
): number {
  if (u.kind !== KIND.fireEngine && u.kind !== KIND.ladder) return NaN;
  const lat = standLat(L, sc, l);
  const ll = L.length[l]!;
  let best = Infinity;
  let stand = NaN;
  for (let o = TRY_FROM_M; o >= TRY_TO_M; o -= TRY_STEP_M) {
    const s = at + o;
    if (s < Math.min(len, ll - 2) || s > ll - 2) continue;
    let cost = -BACK_COST * o;
    for (const m of mates) {
      const j = m.vi;
      if (m === u || j < 0 || !V.alive[j] || V.link[j]! >> 1 !== l >> 1 || V.hold[j] === Infinity) continue;
      const front =
        V.link[j] === l ? Math.max(V.hold[j]!, V.s[j]!) : ll - Math.max(V.hold[j]!, V.s[j]!) + V.len[j]!;
      if (s > front - V.len[j]! - STAND_GAP_M && s - len < front + STAND_GAP_M) cost = Infinity;
      else if (s > front) cost += PASS_COST;
    }
    if (cost >= best) continue;
    linkPoint(net, L, l, Math.max(s - len / 2, 0), lat, 0, pt);
    cost += Math.max(waterFrom(w, sc, u.kind, pt[0]!, pt[2]!), NEAR_ENOUGH_M);
    if (cost >= best) continue;
    best = cost;
    stand = o;
  }
  return stand;
}

/** Where across link l a unit stands at site sc: the middle of the outermost lane on the building's side. */
export function standLat(L: Links, sc: Site, l: number): number {
  const right = L.offset0[l]! + (L.lanes[l]! - 1) * LANE_W;
  if (!sc.side) return right;
  if ((l === sc.l ? sc.side : -sc.side) > 0) return right;
  // to the left: the outermost lane of the way back, or the innermost of a one-way street
  const r = l ^ 1;
  return L.valid[r] ? -(L.offset0[r]! + (L.lanes[r]! - 1) * LANE_W) : L.offset0[l]!;
}
