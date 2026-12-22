// A crashed car taken away (user 2026-12-22: "a tow vehicle that tows away the first car, then a second tow
// truck for the second car"): the truck's hydraulic arm lifts the wreck over onto its deck, as Prague's tow
// trucks do, and it rides there until the truck has left the area.
import { FLAG_DRAPE, FLAG_SOURCE, FLAG_WRECK } from '../protocol';
import type { SimWorld } from '../world';
import type { Links } from './links';
import type { Scene, Site, Unit } from './scene-types';
import type { Vehicles } from './vehicles';

/** Slinging the car, then lifting it over (s; estimates). */
const SLING_S = 14;
const LIFT_S = 12;
/** The deck's height and its middle behind the truck's (m); how high the arm lifts a car over. */
const DECK_M = 1.16;
const DECK_BACK_M = 1.35;
const OVER_M = 3.2;
const TRUCK_HALF_M = 4;
/** On a one-way street a truck stops behind the police car, this far from the crash (m). */
const BEHIND_M = 20;

interface Load {
  truck: number;
  truckId: number;
  car: number;
  carId: number;
  t: number;
  x: number;
  y: number;
  z: number;
  h: number;
}

export class Loads {
  private readonly list: Load[] = [];
  /** Cars loaded, and how far the arm reached at most (m; stats). */
  loaded = 0;
  reach = 0;

  /** Truck unit u takes wreck k of scene sc: from now on it is no vehicle of the traffic any more. */
  take(w: SimWorld, V: Vehicles, sc: Scene, u: Unit, k: number): void {
    const car = sc.slots[k]!;
    const i = sc.vis[k]!;
    const o = car * 4;
    const P = w.agents.pos;
    if (u.vi < 0) w.agents.despawn(car, !w.window.hidden(P[o]!, P[o + 2]!));
    else {
      w.agents.tow[u.slot] = car;
      const p = u.slot * 4;
      this.reach = Math.max(this.reach, Math.hypot(P[o]! - P[p]!, P[o + 2]! - P[p + 2]!));
      this.list.push({
        truck: u.slot,
        truckId: w.agents.id[u.slot]!,
        car,
        carId: w.agents.id[car]!,
        t: 0,
        x: P[o]!,
        y: P[o + 1]!,
        z: P[o + 2]!,
        h: P[o + 3]!,
      });
    }
    V.remove(i);
    sc.vis.splice(k, 1);
    sc.slots.splice(k, 1);
    sc.ids.splice(k, 1);
    this.loaded++;
  }

  /** Seconds a truck needs from slinging the car to driving off. */
  readonly takes = SLING_S + LIFT_S + 3;

  /** Moves the loads (after the vehicles were placed). */
  tick(w: SimWorld, dt: number): void {
    const A = w.agents;
    const P = A.pos;
    for (let k = this.list.length - 1; k >= 0; k--) {
      const m = this.list[k]!;
      if (A.id[m.truck] !== m.truckId || A.id[m.car] !== m.carId) {
        this.list.splice(k, 1);
        continue;
      }
      m.t += dt;
      const o = m.truck * 4;
      const h = P[o + 3]!;
      const bx = P[o]! - Math.cos(h) * DECK_BACK_M;
      const bz = P[o + 2]! - Math.sin(h) * DECK_BACK_M;
      const u = Math.min(Math.max((m.t - SLING_S) / LIFT_S, 0), 1);
      // up, over, down
      const up = smooth(0, 0.35, u);
      const over = smooth(0.25, 0.8, u);
      const down = smooth(0.78, 1, u);
      const lift = up * OVER_M + (DECK_M - OVER_M) * down;
      // (a car parked the other way round on the deck looks as good: the smaller turn)
      let dh = h - m.h;
      dh = Math.atan2(Math.sin(dh), Math.cos(dh));
      if (Math.abs(dh) > Math.PI / 2) dh -= Math.sign(dh) * Math.PI;
      const drape = P[o + 1]! === 0;
      const y0 = drape ? 0 : m.y + (P[o + 1]! - m.y) * over;
      A.set(
        m.car,
        m.x + (bx - m.x) * over,
        y0 + (u > 0 ? lift : 0),
        m.z + (bz - m.z) * over,
        m.h + dh * over,
      );
      A.level[m.car] = A.level[m.truck]!;
      A.high[m.car] = A.high[m.truck]!;
      A.flags[m.car] = (A.flags[m.car]! & FLAG_SOURCE) | FLAG_WRECK | (A.flags[m.truck]! & FLAG_DRAPE);
    }
  }
}

function smooth(a: number, b: number, v: number): number {
  const t = Math.min(Math.max((v - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
}

/**
 * The other side of the street, for the tow trucks of a crash: they come up beside the wrecks there, with
 * nothing to pass, and drive straight off. Undefined on a one-way street (they come up behind the police).
 */
export function towSite(L: Links, sc: Scene): Site | undefined {
  const r = sc.l ^ 1;
  if (!L.valid[r]) return undefined;
  return { l: r, s: Math.max(L.length[r]! - sc.s, 1), x: sc.x, z: sc.z };
}

/** Where a tow truck stops on link l (its front, m along it): beside the nearest wreck, or short of one on it. */
export function towStand(V: Vehicles, L: Links, sc: Scene, l: number): number {
  if (l === sc.l) return sc.s - BEHIND_M;
  let at = Infinity;
  for (const i of sc.vis) {
    if (!V.alive[i]) continue;
    // (a head-on crash: one of them is on this side)
    if (V.link[i] === l) return V.s[i]! - V.len[i]! - 3;
    const mid = L.length[l]! - V.s[i]! + V.len[i]! / 2;
    at = Math.min(at, mid + DECK_BACK_M + TRUCK_HALF_M);
  }
  return Math.min(at, L.length[l]! - 1);
}

/** The wreck nearest truck u, as an index into the scene's list (-1: none left). */
export function nearestWreck(w: SimWorld, sc: Scene, u: Unit): number {
  const P = w.agents.pos;
  const x = u.vi >= 0 ? P[u.slot * 4]! : sc.x;
  const z = u.vi >= 0 ? P[u.slot * 4 + 2]! : sc.z;
  let best = -1;
  let bestD = Infinity;
  for (let k = 0; k < sc.slots.length; k++) {
    const o = sc.slots[k]! * 4;
    const d = Math.hypot(P[o]! - x, P[o + 2]! - z);
    if (d < bestD) {
      bestD = d;
      best = k;
    }
  }
  return best;
}
