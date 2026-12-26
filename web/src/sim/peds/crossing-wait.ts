// When people wait to cross, and where they stand while they do (peds/index.ts decides it at the
// waiting spot, a step before the kerb, so they stand still there instead of pacing to the kerb and
// back, user 2026-12-10).
import { PF_PRIORITY, WALK, type PedData } from '../data/peds';
import type { Links } from '../traffic/links';
import { isTransit } from '../obstacles';
import { WAIT } from '../waits';
import type { SimWorld } from '../world';
import type { CrossingSignals } from './crossing-signals';
import type { Walkers } from './walkers';
import type { ZebraGaps } from './zebra-gaps';

/** A car this close to a crossing is at it (m). */
const CROSS_CLEAR_M = 9;
/** People let the cars go first where these have the right of way, not longer than this (s): then they cross anyway (the cars stop for them; never through). */
const CROSS_MAX_WAIT_S = 25;
/**
 * Trams have priority over people everywhere, also on a zebra (Czech road rules): nobody steps onto a
 * crossing while a tram, bus or train comes from this close (m), however long they waited (user 2026-12-09:
 * "trams have the advantage and people should move away") …
 */
const TRAM_CLEAR_M = 30;
/** … and it would be there within this (s). */
const TRAM_S = 6;
/** One held by people asks for room from this near (m). */
const TRAM_PRESS_M = 12;
/** A car that would be there within CAR_S (s) lets the patient wait; within CAR_STOPS_S it cannot stop any more. */
const CAR_FAR_M = 25;
const CAR_S = 3.5;
const CAR_STOPS_S = 1.3;
/** People make way for one that asks for room this long (s). */
const PRESS_MAX_S = 20;
/** After this long (s) at a crossing without lights, or with them, people go another way. */
export const GIVE_UP_S = 50;
export const GIVE_UP_LIGHTS_S = 110;
/** A tram this close is on the crossing people clear at red (m). */
const TRAM_ON_M = 7;
/** People wait for blue lights coming within this (m). */
const BLUE_NEAR_M = 60;
/** Half the width of the way across that must be free of bodies before anyone starts (m). */
const WAY_HALF_M = 1.2;
/** Waiting in a tram's way this long (s), a person walks on out of it. */
const HOLDS_TRAM_S = 3;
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
/** People step back to their waiting spot this fast (m/s). */
export const STEP_BACK_V = 1.2;
/**
 * On a zebra people have priority over cars, yet this share of them waits for the cars near it to
 * pass anyway (user 2026-12-09: "make the people wait from time to time the cars to pass even though
 * they have the right to cross"); per person and crossing.
 */
const ZEBRA_PATIENT = 0.35;

/** What holdBefore() last found somebody waits for: a WAIT code and the vehicle's slot (-1: a light). */
export const heldFor = { why: 0, by: -1 };
function wait(why: number, by: number): true {
  heldFor.why = why;
  heldFor.by = by;
  return true;
}

/** A stable 0–1 value per (a, b), no RNG draw (a person's mood at one crossing). */
export function hash01(a: number, b: number): number {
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
  gaps: ZebraGaps | null = null,
): boolean {
  if (d.net.edgeCls[n >> 1] !== WALK.crossing) return false;
  if (d.net.edgeCls[l >> 1] === WALK.crossing && (!xsig || xsig.item[l >> 1] === xsig.item[n >> 1]))
    return false;
  if (holdsTram(w, P, i))
    // they clear the track, even at red, once no other tram and no car is right there
    return (
      (vehicleAtCrossing(w, d, n >> 1, TRAM_ON_M, true) ||
        vehicleAtCrossing(w, d, n >> 1, CROSS_CLEAR_M, false)) &&
      wait(WAIT.pedTram, w.obstacles.found)
    );
  if (mustWait(w, P, d, xsig, i, n >> 1, gaps)) return true;
  // (a tram, or a car standing, on its second half: the whole crossing must be free)
  const m = onward(d, L, n);
  if (m < 0) return false;
  if (shutOff(w, d, m >> 1, gaps)) return wait(WAIT.pedBody, w.obstacles.found);
  if (xsig !== null && xsig.ctrl[m >> 1]! >= 0) return false;
  return comes(w, d, m >> 1, TRAM_CLEAR_M, TRAM_S, true) && wait(WAIT.pedTram, w.obstacles.found);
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
  gaps: ZebraGaps | null = null,
): boolean {
  if (xsig !== null && !xsig.walk(ce)) return wait(WAIT.pedRed, -1);
  // blue lights coming: everyone lets them pass, at green too
  if (w.calls.blueN) {
    const m = d.net.vertStart[ce]!;
    if (w.calls.blueComing(d.net.vx[m]!, d.net.vz[m]!, BLUE_NEAR_M)) return wait(WAIT.pedBlue, -1);
  }
  // at green nothing holds them but a body standing on their way over: the cars and trams across it have
  // red. (A third of them let the cars near a zebra go first, at green too, where those cars stood at
  // their red: people stood through one green after another, user 2026-12-22)
  if (xsig !== null && xsig.ctrl[ce]! >= 0 && !xsig.dark(ce))
    return shutOff(w, d, ce, gaps) && wait(WAIT.pedBody, w.obstacles.found);
  const zebra = (d.walkFlags[ce]! & PF_PRIORITY) !== 0;
  // trams go first, and nobody steps right before a car that could not stop any more
  if (comes(w, d, ce, TRAM_CLEAR_M, TRAM_S, true)) return wait(WAIT.pedTram, w.obstacles.found);
  if (comes(w, d, ce, CAR_FAR_M, CAR_STOPS_S, false)) return wait(WAIT.pedComes, w.obstacles.found);
  // whoever has a vehicle waiting for them right now goes on out of its way: each waiting for the other held
  // queues for minutes (Klárov, user 2026-12-17; zebras, 2026-12-24)
  const nudge = w.agents.nudge[P.slot[i]!]!;
  if (nudge > 0 && w.tick - nudge <= BLOCKER_TICKS)
    return shutOff(w, d, ce, gaps) && wait(WAIT.pedBody, w.obstacles.found);
  if (P.waitT[i]! < PRESS_MAX_S && pressingAtCrossing(w, d, ce))
    return wait(WAIT.pedPress, w.obstacles.found);
  const patient = zebra && hash01(w.agents.id[P.slot[i]!]!, ce) < ZEBRA_PATIENT;
  if ((!zebra || patient) && P.waitT[i]! < CROSS_MAX_WAIT_S && comes(w, d, ce, CAR_FAR_M, CAR_S, false))
    return wait(WAIT.pedComes, w.obstacles.found);
  return shutOff(w, d, ce, gaps) && wait(WAIT.pedBody, w.obstacles.found);
}

/** Half the way across counts for a vehicle coming (m). */
const half = (d: PedData, e: number): number => Math.min(6, d.net.length[e]! / 2);

/**
 * A vehicle comes to crossing edge e within `secs` (or is on it). One that stands, has gone by or drives
 * elsewhere is no reason to wait: on streets with many trams there is always one within 30 m, and people
 * stood for a minute and more (user 2026-12-24).
 */
function comes(
  w: SimWorld,
  d: PedData,
  e: number,
  r: number,
  secs: number,
  transit: boolean,
  since = 0,
): boolean {
  const net = d.net;
  const v0 = net.vertStart[e]!;
  const v1 = net.vertStart[e + 1]! - 1;
  const x = (net.vx[v0]! + net.vx[v1]!) / 2;
  const z = (net.vz[v0]! + net.vz[v1]!) / 2;
  return w.obstacles.coming(x, z, r, half(d, e), secs, transit, since);
}

/**
 * A car that asked for room (PRESS_AFTER_S) before crossing edge e, or a tram, bus or train held by a
 * person in its way (transit/hold.ts): people stepped onto the crossing one after another, and the tram,
 * ready to go, waited for them for minutes (Malostranská, user 2026-12-17).
 */
function pressingAtCrossing(w: SimWorld, d: PedData, e: number): boolean {
  const since = Math.max(1, w.tick - PRESS_TICKS);
  return comes(w, d, e, CROSS_CLEAR_M, 0, false, since) || comes(w, d, e, TRAM_PRESS_M, 0, true, since);
}

/** Something lies across crossing edge e, and there is no gap to go through either (zebra-gaps.ts). */
function shutOff(w: SimWorld, d: PedData, e: number, gaps: ZebraGaps | null): boolean {
  if (!bodyOnWay(w, d, e)) return false;
  const by = w.obstacles.found;
  if (gaps && !Number.isNaN(gaps.over(w, e))) return false;
  w.obstacles.found = by;
  return true;
}

/** Any vehicle's body lies across crossing edge e (its exact outline, not its distance). */
export function bodyOnWay(w: SimWorld, d: PedData, e: number): boolean {
  const net = d.net;
  const v0 = net.vertStart[e]!;
  const v1 = net.vertStart[e + 1]! - 1;
  const x = net.vx[v0]!;
  const z = net.vz[v0]!;
  const dx = net.vx[v1]! - x;
  const dz = net.vz[v1]! - z;
  const len = Math.hypot(dx, dz);
  return w.obstacles.ahead(x, z, Math.atan2(dz, dx), len, WAY_HALF_M, 3, -2, -1, -1, -1) < len;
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
