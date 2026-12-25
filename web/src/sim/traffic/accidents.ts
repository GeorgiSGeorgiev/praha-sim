// Accidents (M5): crashes happen at the per-vehicle-km rate of logistics.json
// (enforcement.yaml enforcement-model: dry / wet / icy road; estimates) over the kilometres the
// window's vehicles drive, counted in game time (the clock runs GAME_SECONDS_PER_REAL_SECOND times
// faster than the agents move), and open a crash scene (scenes.ts). It is always one of two
// vehicles that really meet (impact.ts).
import { agentRate, GAME_SECONDS_PER_REAL_SECOND } from '../../core/clock';
import { hashString, Rng } from '../../core/rng';
import type { SimWorld } from '../world';
import { INC_CRASH } from '../incidents';
import { type Asked, Impacts, partnerOf, REAR, type Pair } from './impact';
import { SCENE_CRASH, type Scenes } from './scenes';
import { RULE_DRUNK, RULE_SPEEDER, type Vehicles } from './vehicles';
import type { TrafficWindow } from './window';
import type { Links } from './links';

/** Per vehicle-km on a dry road when logistics.json has no rate (enforcement.yaml estimate). */
const DEFAULT_RATE = 1e-6;
/** At most this many crash scenes at a time in the window. */
const MAX_OPEN = 2;
/** A crash asked for at a point happens at most this far from it (m), and within this time (s). */
const PICK_M = 180;
const ASK_S = 60;
/**
 * A speeding driver's crash risk per km against the others' (estimate: speed is the cause of 13.8 %
 * of Czech accidents in 2025, enforcement.yaml, with 10 % of trips speeding; Nilsson's power model
 * gives about 2x for 15-30 % over the limit).
 */
export const SPEED_RISK = 2;
/** ... and for a drunk driver (enforcement.yaml, drink_driving_night: an assumption). */
export const DRUNK_RISK = 15;
/** Risk weight of vehicle i: its speed, times SPEED_RISK if it is speeding. */
function risk(V: Vehicles, i: number): number {
  const r = V.rule[i]!;
  return V.v[i]! * (r & RULE_SPEEDER ? SPEED_RISK : 1) * (r & RULE_DRUNK ? DRUNK_RISK : 1);
}
export class Accidents {
  /** Per vehicle-km, by road surface: dry, wet, icy. */
  readonly rate = new Float64Array([DEFAULT_RATE, 1.8 * DEFAULT_RATE, 3 * DEFAULT_RATE]);
  /** Road surface: 0 dry, 1 wet, 2 icy (the weather's, weather-effects.ts surfaceOf). */
  surface = 0;
  crashes = 0;
  rearEnds = 0;
  /** Crashes of a speeding vehicle. */
  speeding = 0;
  /** Expected crashes accumulated, and the level at which the next one happens (exponential draw). */
  private due = 0;
  private at = NaN;
  /** Its own random stream: the other systems' draws do not shift with the accident model's. */
  private readonly rng = new Rng(hashString('accidents'));
  readonly impacts = new Impacts();
  private readonly pair: Pair = { a: -1, b: -1, how: REAR };
  private readonly asked: Asked[] = [];

  setRates(values: Record<string, number> | undefined): void {
    if (!values) return;
    this.rate[0] = values.accident_per_vehicle_km_dry ?? this.rate[0]!;
    this.rate[1] = values.accident_per_vehicle_km_wet ?? this.rate[1]!;
    this.rate[2] = values.accident_per_vehicle_km_ice ?? this.rate[2]!;
  }

  /** Accumulates the window's vehicle-km this tick and opens a crash when one is due. */
  tick(w: SimWorld, V: Vehicles, L: Links, win: TrafficWindow, scenes: Scenes, t: number, dt: number): void {
    if (dt <= 0) return;
    this.surface = w.weather.surface;
    this.impacts.tick(
      w,
      V,
      L,
      dt,
      (p) => this.crashed(w, V, win, scenes, t, p),
      // (the two did not meet after all: another pair)
      (a) => this.asked.push(a),
    );
    for (let k = this.asked.length - 1; k >= 0; k--) {
      const a = this.asked[k]!;
      a.left -= dt;
      if (a.left < 0 || (w.tick % 5 === 0 && this.crashAt(w, V, L, 0, a))) this.asked.splice(k, 1);
    }
    let m = 0;
    for (let i = 0; i < V.n; i++) if (V.alive[i] && V.hold[i] === Infinity) m += risk(V, i);
    const gameX = (GAME_SECONDS_PER_REAL_SECOND * w.speed) / agentRate(w.speed);
    this.due += ((m * dt) / 1000) * this.rate[this.surface]! * w.weather.crash * gameX;
    if (Number.isNaN(this.at)) this.at = -Math.log(1 - this.rng.next());
    if (this.due < this.at) return;
    let open = 0;
    for (const s of scenes.list) if (s.type === SCENE_CRASH) open++;
    // (nobody near another one now: tried again)
    if (
      open + this.impacts.list.length < MAX_OPEN &&
      (w.tick % 5 !== 0 || !this.crashAt(w, V, L, this.rng.next()))
    )
      return;
    this.due -= this.at;
    this.at = -Math.log(1 - this.rng.next());
  }

  /**
   * A crash of a moving vehicle drawn at r in [0, 1) (by speed) or, with `at`, of the one nearest that
   * point, with the vehicle behind it, ahead of it or coming (impact.ts). False when none has a partner now.
   */
  crashAt(w: SimWorld, V: Vehicles, L: Links, r: number, at: Asked | null = null): boolean {
    let best = -1;
    let bestD = Infinity;
    let sum = 0;
    for (let i = 0; i < V.n; i++) {
      if (!V.alive[i] || !partnerOf(V, L, i, this.pair)) continue;
      const o = V.slot[i]! * 4;
      const d = at ? Math.hypot(w.agents.pos[o]! - at.x, w.agents.pos[o + 2]! - at.z) : 0;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
      sum += risk(V, i);
    }
    if (best < 0 || (at && bestD > PICK_M)) return false;
    if (!at) {
      let left = r * sum;
      for (let i = 0; i < V.n && left > 0; i++) {
        if (!V.alive[i] || !partnerOf(V, L, i, this.pair)) continue;
        left -= risk(V, i);
        best = i;
      }
    }
    this.impacts.start(w, V, partnerOf(V, L, best, this.pair)!, at);
    return true;
  }

  /** Asked for at (x, z): at once, or as soon as two vehicles there can meet. */
  ask(w: SimWorld, V: Vehicles, L: Links, x: number, z: number): void {
    const at = { x, z, left: ASK_S };
    if (!this.crashAt(w, V, L, 0, at)) this.asked.push(at);
  }

  /** The two have hit and stand: a scene. */
  private crashed(w: SimWorld, V: Vehicles, win: TrafficWindow, scenes: Scenes, t: number, p: Pair): void {
    // (the one behind first: the scene, its closure and the units are placed by it)
    const first = p.how === REAR ? p.b : p.a;
    const second = p.how === REAR ? p.a : p.b;
    const o = V.slot[first]! * 4;
    if (p.how === REAR) this.rearEnds++;
    w.incidents.record(
      w.agents,
      w.tick,
      w.time,
      INC_CRASH,
      V.slot[first]!,
      V.slot[second]!,
      w.agents.pos[o]!,
      w.agents.pos[o + 2]!,
    );
    this.crashes++;
    if (V.rule[p.b]! & RULE_SPEEDER) this.speeding++;
    scenes.open(w, V, win, SCENE_CRASH, [first, second], t);
  }
}
