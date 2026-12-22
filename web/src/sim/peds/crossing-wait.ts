// When people wait to cross, and where they stand while they do (peds/index.ts decides it at the
// waiting spot, a step before the kerb, so they stand still there instead of pacing to the kerb and
// back, user 2026-12-10).
import { PF_PRIORITY, WALK, type PedData } from '../data/peds';
import type { Links } from '../traffic/links';
import { isTransit } from '../obstacles';
import type { SimWorld } from '../world';
import type { CrossingSignals } from './crossing-signals';
import { shared } from './make-room';
import type { Walkers } from './walkers';

/** People wait at a crossing while a vehicle is this close to it (m) … */
const CROSS_CLEAR_M = 9;
/** … but not longer than this (s): then they cross anyway (the cars stop for them; never through). */
const CROSS_MAX_WAIT_S = 25;
/**
 * Trams have priority over people everywhere, also on a zebra (Czech road rules): nobody steps onto a
 * crossing while a tram, bus or train is this close (m), however long they waited (user 2026-12-09:
 * "trams have the advantage and people should move away") …
 */
const TRAM_CLEAR_M = 30;
/** … unless it stands there this long (a tram at a stop or a red light by the crossing, s). */
const TRAM_MAX_WAIT_S = 60;
/**
 * … and at a signalled crossing showing green only one this close (m): its body stands on the crossing.
 * The trams across it have red then: people waited out their green for a tram standing at its own
 * light, and the next one, for minutes (Karlova, user 2026-12-22).
 */
const TRAM_ON_M = 7;
/** Waiting in a tram's way this long (s), a person walks on out of it. */
const HOLDS_TRAM_S = 3;
/** People waiting stand in up to this much of depth behind the first row (m), each at a place of their own. */
const ROWS_M = 2.5;
/** The width of a crossing people keep to, as drawn (render/roads/crossings.ts), less a margin (m). */
const ZEBRA_MIN_M = 2.5;
const ZEBRA_MAX_M = 4;
const ZEBRA_MARGIN_M = 0.8;
/** People head for the zebra over the last metres of a walkway without a side of its own (m). */
export const APPROACH_M = 9;
/**
 * A car that has waited for people in its way PRESS_AFTER_S asks for room (traffic/vehicles.ts), and
 * nobody else steps onto a crossing within CROSS_CLEAR_M of it until it has passed (a steady stream
 * over a zebra held a car, and the queue behind it, for minutes; user 2026-12-17). An ask for room
 * lasts this many ticks after the car last found a person in its way.
 */
const PRESS_TICKS = 30;
/** A nudge this many ticks old or newer means a vehicle has the person in its way now. */
const BLOCKER_TICKS = 10;
/** A vehicle this close to a crossing's middle stands on it (m). */
const ON_CROSSING_M = 3.5;
/** People waiting to cross stand this far back from the end of their walkway (m) … */
const WAIT_BACK_M = 1.5;
/** … and this much further while a vehicle has nudged them (m). */
const NUDGED_BACK_M = 3;
/** People step back to their waiting spot this fast (m/s). */
export const STEP_BACK_V = 1.2;
/**
 * On a zebra people have priority over cars, yet this share of them waits for the cars near it to
 * pass anyway (user 2026-12-09: "make the people wait from time to time the cars to pass even though
 * they have the right to cross"); per person and crossing.
 */
const ZEBRA_PATIENT = 0.35;

/** A stable 0–1 value per (a, b), no RNG draw (a person's mood at one crossing). */
function hash01(a: number, b: number): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x632be5ab, 0xc2b2ae35);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  return (h >>> 0) / 4294967296;
}

/**
 * The crossing that goes on from the end of crossing link n (a crossing drawn in two halves that meet
 * on the road), or -1.
 */
function onward(d: PedData, L: Links, n: number): number {
  const node = L.to[n]!;
  for (let k = L.outStart[node]!; k < L.outStart[node + 1]!; k++) {
    const m = L.outList[k]!;
    if (m !== (n ^ 1) && d.net.edgeCls[m >> 1] === WALK.crossing) return m;
  }
  return -1;
}

/**
 * Whether person i, on link l, must stop before link n: only before a crossing, and not in the middle
 * of the road, on the first half of one whose second half has the same lights (people waited there).
 */
export function holdBefore(
  w: SimWorld,
  P: Walkers,
  d: PedData,
  L: Links,
  xsig: CrossingSignals | null,
  i: number,
  l: number,
  n: number,
): boolean {
  if (d.net.edgeCls[n >> 1] !== WALK.crossing) return false;
  if (d.net.edgeCls[l >> 1] === WALK.crossing && (!xsig || xsig.ctrl[l >> 1] === xsig.ctrl[n >> 1]))
    return false;
  if (holdsTram(w, P, i))
    // they clear the track, even at red, once no other tram and no car is right there
    return (
      vehicleAtCrossing(w, d, n >> 1, TRAM_ON_M, true) ||
      vehicleAtCrossing(w, d, n >> 1, CROSS_CLEAR_M, false)
    );
  if (mustWait(w, P, d, xsig, i, n >> 1)) return true;
  // (a tram, or a car standing, on its second half: the whole crossing must be free)
  const m = onward(d, L, n);
  if (m < 0 || P.waitT[i]! >= TRAM_MAX_WAIT_S) return false;
  const green = xsig !== null && xsig.ctrl[m >> 1]! >= 0;
  return (
    vehicleAtCrossing(w, d, m >> 1, green ? TRAM_ON_M : TRAM_CLEAR_M, true) ||
    vehicleAtCrossing(w, d, m >> 1, ON_CROSSING_M, false)
  );
}

/**
 * Person i has waited a moment at a crossing with a tram held by them: a refuge between two halves of a
 * crossing can lie on the track (Národní divadlo, 2026-12-22), and they waited there for the tram to
 * pass while it waited for them, one after another: trams stood along all of Národní for minutes.
 */
function holdsTram(w: SimWorld, P: Walkers, i: number): boolean {
  const A = w.agents;
  const slot = P.slot[i]!;
  const nudge = A.nudge[slot]!;
  if (nudge <= 0 || w.tick - nudge > BLOCKER_TICKS || P.waitT[i]! < HOLDS_TRAM_S) return false;
  const by = A.nudgeBy[slot]!;
  return by >= 0 && isTransit(A.kind[by]!) && w.tick - A.press[by]! <= BLOCKER_TICKS;
}

/** Lateral position (m) within the drawn zebra of a crossing `width` m wide, from the share `off`. */
export function zebraLat(off: number, width: number): number {
  return off * (Math.min(ZEBRA_MAX_M, Math.max(ZEBRA_MIN_M, width)) - ZEBRA_MARGIN_M);
}

/**
 * Whether person i must wait before crossing edge ce: at a signalled one for green; never in front of
 * a tram; on a zebra they walk on (cars give way) unless they are one who lets cars pass; elsewhere
 * they wait while a vehicle is near it (then cross anyway after a while: the cars stop).
 */
export function mustWait(
  w: SimWorld,
  P: Walkers,
  d: PedData,
  xsig: CrossingSignals | null,
  i: number,
  ce: number,
): boolean {
  if (xsig !== null && !xsig.walk(ce)) return true;
  const zebra = (d.walkFlags[ce]! & PF_PRIORITY) !== 0;
  const patient = zebra && hash01(w.agents.id[P.slot[i]!]!, ce) < ZEBRA_PATIENT;
  // waiting on a surface cars drive on too (a living street's mouth) with a vehicle stopped behind
  // them: they are its blocker, so they cross and clear its way (only trams stop them); each waiting
  // for the other held a queue of 35 cars and two trams for minutes (Klárov, user 2026-12-17)
  // (and a car asking for room never holds the one in its way)
  const nudge = w.agents.nudge[P.slot[i]!]!;
  const blocker = nudge > 0 && w.tick - nudge <= BLOCKER_TICKS;
  if (blocker && shared(d.net.edgeCls[P.link[i]! >> 1]!))
    return vehicleAtCrossing(w, d, ce, TRAM_CLEAR_M, true);
  // at a green light only a tram on the crossing itself holds them
  const tramM = xsig !== null && xsig.ctrl[ce]! >= 0 && !xsig.dark(ce) ? TRAM_ON_M : TRAM_CLEAR_M;
  return (
    (!blocker && pressingAtCrossing(w, d, ce)) ||
    (P.waitT[i]! < TRAM_MAX_WAIT_S &&
      (vehicleAtCrossing(w, d, ce, tramM, true) ||
        // a car standing on the crossing itself (queued over it): nobody walks through it
        vehicleAtCrossing(w, d, ce, ON_CROSSING_M, false))) ||
    ((!zebra || patient) &&
      P.waitT[i]! < CROSS_MAX_WAIT_S &&
      vehicleAtCrossing(w, d, ce, CROSS_CLEAR_M, false))
  );
}

/**
 * How far before the end of their walkway person i waits to cross (m): a sidewalk drawn along its road
 * ends at the junction node, inside the crossing street, where people stood in the cars' way; further
 * back while a vehicle finds them in its way (a tram passing a narrow island: stepping sideways put
 * them in the car lane).
 */
export function waitBack(w: SimWorld, P: Walkers, i: number, zebra: boolean): number {
  const nudge = w.agents.nudge[P.slot[i]!]!;
  const row = zebra ? hash01(w.agents.id[P.slot[i]!]!, 7) * ROWS_M : 0;
  return WAIT_BACK_M + row + (nudge > 0 && w.tick - nudge <= 10 ? NUDGED_BACK_M : 0);
}

/**
 * A car that asked for room (PRESS_AFTER_S) near crossing edge e, or a tram, bus or train held by a
 * person in its way (transit/hold.ts): after a minute by a standing tram people stepped onto the
 * crossing one after another, and the tram, ready to go, waited for them for minutes (Malostranská,
 * user 2026-12-17).
 */
function pressingAtCrossing(w: SimWorld, d: PedData, e: number): boolean {
  const net = d.net;
  const v0 = net.vertStart[e]!;
  const v1 = net.vertStart[e + 1]! - 1;
  const x = (net.vx[v0]! + net.vx[v1]!) / 2;
  const z = (net.vz[v0]! + net.vz[v1]!) / 2;
  const since = w.tick - PRESS_TICKS;
  return (
    w.obstacles.pressingNear(x, z, CROSS_CLEAR_M, since, false) ||
    w.obstacles.pressingNear(x, z, TRAM_CLEAR_M, since, true)
  );
}

/** A vehicle (`transit`: a tram, bus or train) within r m of the middle of crossing edge e. */
function vehicleAtCrossing(w: SimWorld, d: PedData, e: number, r: number, transit: boolean): boolean {
  const net = d.net;
  const v0 = net.vertStart[e]!;
  const v1 = net.vertStart[e + 1]! - 1;
  return w.obstacles.vehicleNear(
    (net.vx[v0]! + net.vx[v1]!) / 2,
    (net.vz[v0]! + net.vz[v1]!) / 2,
    r,
    0,
    transit,
    true,
  );
}
