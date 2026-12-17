// Accidents (M5): crashes happen at the per-vehicle-km rate of logistics.json
// (enforcement.yaml enforcement-model: dry / wet / icy road; estimates) over the kilometres the
// window's vehicles drive, counted in game time (the clock runs GAME_SECONDS_PER_REAL_SECOND times
// faster than the agents move), and open a crash scene (scenes.ts). A crash is either a rear-end
// (a moving vehicle close behind its lane leader: both stop) or a single vehicle (a kerb, a post).
import { agentRate, GAME_SECONDS_PER_REAL_SECOND } from '../../core/clock';
import { KIND } from '../kinds';
import { hashString, Rng } from '../../core/rng';
import type { SimWorld } from '../world';
import { INC_CRASH } from '../incidents';
import { SCENE_CRASH, type Scenes } from './scenes';
import { RULE_SPEEDER, type Vehicles } from './vehicles';
import type { TrafficWindow } from './window';
import type { Links } from './links';

/** Per vehicle-km on a dry road when logistics.json has no rate (enforcement.yaml estimate). */
const DEFAULT_RATE = 1e-6;
/** At most this many crash scenes at a time in the window. */
const MAX_OPEN = 2;
/** A rear-end needs the follower this close (m) behind its leader, both moving. */
const REAR_END_GAP_M = 4;
/**
 * A speeding driver's crash risk per km against the others' (estimate: speed is the cause of 13.8 %
 * of Czech accidents in 2025, enforcement.yaml, with 10 % of trips speeding; Nilsson's power model
 * gives about 2x for 15-30 % over the limit).
 */
export const SPEED_RISK = 2;
/** Risk weight of vehicle i: its speed, times SPEED_RISK if it is speeding. */
function risk(V: Vehicles, i: number): number {
  return V.rule[i]! & RULE_SPEEDER ? V.v[i]! * SPEED_RISK : V.v[i]!;
}
/** Only vehicles at least this fast (m/s) crash. */
const MIN_V = 4;

/** Kinds that never crash here (scene units, transit, the trailer that follows its tractor). */
function eligible(kind: number): boolean {
  return kind !== KIND.police && kind !== KIND.tow && kind !== KIND.ambulance && kind !== KIND.trailer;
}

export class Accidents {
  /** Per vehicle-km, by road surface: dry, wet, icy. */
  readonly rate = new Float64Array([DEFAULT_RATE, 1.8 * DEFAULT_RATE, 3 * DEFAULT_RATE]);
  /** Road surface: 0 dry, 1 wet, 2 icy (weather is a placeholder until M7). */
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
  private readonly pick: number[] = [];

  setRates(values: Record<string, number> | undefined): void {
    if (!values) return;
    this.rate[0] = values.accident_per_vehicle_km_dry ?? this.rate[0]!;
    this.rate[1] = values.accident_per_vehicle_km_wet ?? this.rate[1]!;
    this.rate[2] = values.accident_per_vehicle_km_ice ?? this.rate[2]!;
  }

  /** Accumulates the window's vehicle-km this tick and opens a crash when one is due. */
  tick(w: SimWorld, V: Vehicles, L: Links, win: TrafficWindow, scenes: Scenes, t: number, dt: number): void {
    if (dt <= 0) return;
    let m = 0;
    for (let i = 0; i < V.n; i++) if (V.alive[i] && V.hold[i] === Infinity) m += risk(V, i);
    const gameX = (GAME_SECONDS_PER_REAL_SECOND * w.speed) / agentRate(w.speed);
    this.due += ((m * dt) / 1000) * this.rate[this.surface]! * gameX;
    if (Number.isNaN(this.at)) this.at = -Math.log(1 - this.rng.next());
    if (this.due < this.at) return;
    this.due -= this.at;
    this.at = -Math.log(1 - this.rng.next());
    let open = 0;
    for (const s of scenes.list) if (s.type === SCENE_CRASH) open++;
    if (open >= MAX_OPEN) return;
    this.crashAt(w, V, L, win, scenes, t, this.rng.next());
  }

  /**
   * A crash of a moving vehicle drawn at r in [0, 1) (by speed) or, with (x, z), of the moving one
   * nearest that point (tools, tests, a later intervention). Returns the scene, or null.
   */
  crashAt(
    w: SimWorld,
    V: Vehicles,
    L: Links,
    win: TrafficWindow,
    scenes: Scenes,
    t: number,
    r: number,
    x = NaN,
    z = NaN,
  ): ReturnType<Scenes['open']> | null {
    let best = -1;
    let bestD = Infinity;
    let sum = 0;
    for (let i = 0; i < V.n; i++) {
      if (!V.alive[i] || V.hold[i] !== Infinity || V.v[i]! < MIN_V || !eligible(V.kind[i]!)) continue;
      if (V.s[i]! < V.len[i]! + 2 || V.s[i]! > L.length[V.link[i]!]! - 5) continue; // not in a junction
      sum += risk(V, i);
      if (Number.isNaN(x)) continue;
      const o = V.slot[i]! * 4;
      const d = Math.hypot(w.agents.pos[o]! - x, w.agents.pos[o + 2]! - z);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    if (Number.isNaN(x)) {
      let left = r * sum;
      for (let i = 0; i < V.n && best < 0; i++) {
        if (!V.alive[i] || V.hold[i] !== Infinity || V.v[i]! < MIN_V || !eligible(V.kind[i]!)) continue;
        if (V.s[i]! < V.len[i]! + 2 || V.s[i]! > L.length[V.link[i]!]! - 5) continue;
        left -= risk(V, i);
        if (left <= 0) best = i;
      }
    }
    if (best < 0) return null;
    const pick = this.pick;
    pick.length = 0;
    pick.push(best);
    const lead = this.leader(V, L, best);
    if (lead >= 0 && eligible(V.kind[lead]!)) {
      pick.push(lead);
      this.rearEnds++;
    }
    for (const i of pick) V.v[i] = 0;
    const o = V.slot[best]! * 4;
    w.incidents.record(
      w.agents,
      w.tick,
      w.time,
      INC_CRASH,
      V.slot[best]!,
      lead >= 0 ? V.slot[lead]! : -1,
      w.agents.pos[o]!,
      w.agents.pos[o + 2]!,
    );
    this.crashes++;
    if (V.rule[best]! & RULE_SPEEDER) this.speeding++;
    return scenes.open(w, V, win, SCENE_CRASH, pick, t);
  }

  /** The vehicle just ahead in i's lane on its link, if close enough for a rear-end; else -1. */
  private leader(V: Vehicles, L: Links, i: number): number {
    const r = V.rank[i]!;
    const key = L.laneBase[V.link[i]!]! + V.lane[i]!;
    if (r + 1 >= V.laneStart[key + 1]!) return -1;
    const j = V.order[r + 1]!;
    if (!V.alive[j] || V.link[j] !== V.link[i]) return -1;
    const gap = V.s[j]! - V.len[j]! - V.s[i]!;
    return gap < REAR_END_GAP_M && V.v[j]! >= MIN_V * 0.5 ? j : -1;
  }
}
