// How two vehicles come to crash (user 2026-12-22: "during a crash, there should be always 2 vehicles
// involved … it stops and the vehicle behind should make contact, or some of the vehicles coming toward").
// The one picked brakes hard; its partner does not notice in time: the one behind it in its lane runs into
// it, or it runs into the one ahead, or an oncoming one drifts over the centreline into its front. Both are
// moved here and not by the stepper (Vehicles.crash) until they have hit, dented (FLAG_WRECK) and come to
// rest. What happens then is the scene's business (scenes.ts). Speeds and distances are estimates.
import { isUnitKind, KIND, KIND_LOOK } from '../kinds';
import { FLAG_JUMP, FLAG_WRECK } from '../protocol';
import type { SimWorld } from '../world';
import type { Links } from './links';
import { WHY_HOLD, type Vehicles } from './vehicles';

/** Vehicles.crash: on its way into a crash; hit in front; hit at the back. */
export const CRASHING = 1;
export const HIT_FRONT = 2;
export const HIT_REAR = 3;
/** ... and a tow truck backing up to a crashed car (scene-crash.ts moves it). */
export const BACKING = 4;
/** The partner may be this far off (m), behind, ahead or coming. */
const NEAR_M = 45;
const COMING_M = 60;
/** Hard braking, and the braking of the one that sees it too late (m/s²). */
const BRAKE = 7;
const LATE = 2.5;
/** The one behind is never slower than this until it hits (m/s): a contact one can see. */
const HIT_V = 5.5;
/** Bodies end this deep in each other (m): the crumpled part. */
const CRUMPLE_M = 0.3;
/** Room both need on the street ahead of them (m), away from the junction. */
const AHEAD_M = 14;
/** ... and on a one-way street, where the tow truck comes from there (scene-crash.ts). */
const AHEAD_ONE_WAY_M = 22;
/** An oncoming driver overlaps the other's front by about this (m). */
const OFFSET_M = 1.2;
/** Given up after this long (s): something came between them. */
const MAX_S = 12;

export const REAR = 1;
export const HEAD_ON = 2;

export interface Pair {
  /** The one that brakes and is run into; the one that runs into it. */
  a: number;
  b: number;
  how: number;
}

/** A crash asked for at a point, and how long it is still tried for (s). */
export interface Asked {
  x: number;
  z: number;
  left: number;
}

interface Impact extends Pair {
  asked: Asked | null;
  idA: number;
  idB: number;
  t: number;
  hit: boolean;
}

/** Whether vehicle i can be part of a crash: an ordinary vehicle, driving freely, no body on a deck ramp. */
function free(V: Vehicles, L: Links, i: number): boolean {
  const k = V.kind[i]!;
  return (
    V.alive[i] === 1 &&
    V.hold[i] === Infinity &&
    !V.crash[i] &&
    !V.man[i] &&
    // (out of sight it moves in long steps, and may be gone before they meet)
    !V.far[i] &&
    !V.keep[i] &&
    !V.over[i] &&
    V.park[i]! < 0 &&
    V.prev[i]! < 0 &&
    !isUnitKind(k) &&
    k !== KIND.trailer &&
    k !== KIND.tractor &&
    V.s[i]! > V.len[i]! + 2 &&
    V.s[i]! < L.length[V.link[i]!]! - 5
  );
}

/** Still in i's lane: the order is the last tick's, and a vehicle taken away since may have its number again elsewhere. */
const inLane = (V: Vehicles, i: number, j: number): boolean =>
  V.link[j] === V.link[i] && V.lane[j] === V.lane[i];

/** The partner for a crash of moving vehicle i, or null: who runs into it, or whom it runs into. */
export function partnerOf(V: Vehicles, L: Links, i: number, out: Pair): Pair | null {
  if (!free(V, L, i) || V.v[i]! < 3) return null;
  const l = V.link[i]!;
  const room = L.length[l]! - V.s[i]!;
  const key = L.laneBase[l]! + V.lane[i]!;
  const r = V.rank[i]!;
  // the one behind
  if (r > V.laneStart[key]! && room > (L.valid[l ^ 1] ? AHEAD_M : AHEAD_ONE_WAY_M)) {
    const j = V.order[r - 1]!;
    if (inLane(V, i, j) && free(V, L, j) && V.v[j]! > 2.5 && V.s[i]! - V.len[i]! - V.s[j]! < NEAR_M) {
      out.a = i;
      out.b = j;
      out.how = REAR;
      return out;
    }
  }
  // the one ahead (it may stand in a queue)
  if (r + 1 < V.laneStart[key + 1]!) {
    const j = V.order[r + 1]!;
    if (inLane(V, i, j) && free(V, L, j) && V.s[j]! - V.len[j]! - V.s[i]! < NEAR_M && V.v[j]! < V.v[i]! + 3) {
      out.a = j;
      out.b = i;
      out.how = REAR;
      return out;
    }
  }
  // one coming the other way in the lane next to this one
  const q = l ^ 1;
  if (!L.valid[q] || L.lanes[l] !== 1 || L.lanes[q] !== 1 || L.offset0[l]! + L.offset0[q]! > 4.5) return null;
  for (let k = V.laneStart[L.laneBase[q]!]!; k < V.laneStart[L.laneBase[q]! + 1]!; k++) {
    const j = V.order[k]!;
    if (!free(V, L, j) || V.link[j] !== q || V.v[j]! < 4) continue;
    const d = L.length[q]! - V.s[j]! - V.s[i]!;
    if (d < 22 || d > COMING_M) continue;
    out.a = i;
    out.b = j;
    out.how = HEAD_ON;
    return out;
  }
  return null;
}

export class Impacts {
  readonly list: Impact[] = [];
  /** Crashes that did not come about (stats). */
  missed = 0;

  start(w: SimWorld, V: Vehicles, p: Pair, asked: Asked | null = null): void {
    const id = (i: number): number => w.agents.id[V.slot[i]!]!;
    this.list.push({ a: p.a, b: p.b, how: p.how, idA: id(p.a), idB: id(p.b), t: 0, hit: false, asked });
    V.crash[p.a] = V.crash[p.b] = CRASHING;
  }

  /** Moves the pairs on their way into a crash; `done` once both stand, dented. */
  tick(
    w: SimWorld,
    V: Vehicles,
    L: Links,
    dt: number,
    done: (p: Pair) => void,
    missed: (a: Asked) => void,
  ): void {
    for (let k = this.list.length - 1; k >= 0; k--) {
      const m = this.list[k]!;
      const { a, b } = m;
      const alive = (i: number, id: number): boolean =>
        V.alive[i] === 1 && w.agents.id[V.slot[i]!] === id && V.crash[i]! > 0;
      m.t += dt;
      if (!alive(a, m.idA) || !alive(b, m.idB) || (!m.hit && m.t > MAX_S)) {
        if (alive(a, m.idA)) V.crash[a] = 0;
        if (alive(b, m.idB)) {
          V.crash[b] = 0;
          V.standLat[b] = NaN;
        }
        this.list.splice(k, 1);
        this.missed++;
        if (m.asked) missed(m.asked);
        continue;
      }
      if (!m.hit) {
        V.v[a] = Math.max(V.v[a]! - BRAKE * dt, 0);
        V.v[b] = Math.max(V.v[b]! - (this.gap(V, L, m) < 9 ? LATE * dt : 0), HIT_V);
      } else {
        // pushed on together, or stopped dead head-on
        const stop = m.how === HEAD_ON ? 40 : BRAKE;
        V.v[a] = Math.max(V.v[a]! - stop * dt, 0);
        V.v[b] = Math.max(V.v[b]! - stop * dt, 0);
      }
      for (const i of [a, b]) V.s[i] = Math.min(V.s[i]! + V.v[i]! * dt, L.length[V.link[i]!]! - 1);
      if (m.how === HEAD_ON && !m.hit) {
        // drifting over the centreline (place.ts moves it across no faster than it drives)
        V.standLat[b] = -L.offset0[V.link[a]!]! + OFFSET_M;
      }
      const g = this.gap(V, L, m);
      if (!m.hit && g <= -CRUMPLE_M) {
        m.hit = true;
        if (m.how === HEAD_ON) V.s[b] = V.s[b]! + g + CRUMPLE_M;
        else {
          V.s[b] = V.s[b]! + g + CRUMPLE_M;
          V.v[a] = Math.max(V.v[a]!, 0.45 * V.v[b]!);
          V.v[b] = V.v[a]!;
        }
        V.crash[a] = m.how === HEAD_ON ? HIT_FRONT : HIT_REAR;
        V.crash[b] = HIT_FRONT;
        m.t = 0;
      }
      if (m.hit && V.v[a]! <= 0 && V.v[b]! <= 0) {
        // (it stays where the drift had brought it)
        if (m.how === HEAD_ON) V.standLat[b] = V.lat[b]!;
        this.list.splice(k, 1);
        done(m);
      }
    }
    // what is wrecked stands, hazard lights on; the drawing notes which end was hit (agent-layer.ts)
    for (let i = 0; i < V.n; i++) {
      const c = V.crash[i]!;
      if (!V.alive[i] || !c || c === BACKING) continue;
      V.why[i] = WHY_HOLD;
      V.stopT[i] = V.v[i]! > 0 ? 0 : V.stopT[i]! + dt;
      if (c === CRASHING) continue;
      const s = V.slot[i]!;
      w.agents.flags[s] =
        w.agents.flags[s]! | FLAG_WRECK | (c === HIT_REAR && V.stopT[i]! < 3 ? FLAG_JUMP : 0);
    }
  }

  /** Metres between the bodies that will meet (their drawn lengths). */
  private gap(V: Vehicles, L: Links, m: Pair): number {
    const nose = (i: number): number => (V.len[i]! - KIND_LOOK[V.kind[i]!]!.length) / 2;
    const { a, b } = m;
    const spare = nose(a) + nose(b);
    if (m.how === HEAD_ON) return L.length[V.link[a]!]! - V.s[b]! - V.s[a]! + spare;
    return V.s[a]! - V.len[a]! - V.s[b]! + spare;
  }
}
