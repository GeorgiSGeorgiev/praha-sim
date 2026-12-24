// Enforcement (M5): a lorry without a permit on a link of a zone barred to it now (freight.ts) is
// a violation. The police learn of it after a delay (patrols and reports; DETECT_MIN_S plus up to
// DETECT_SPAN_S, an estimate: no free source gives detection times) and stop it wherever it is then:
// it pulls over (a stop scene, scenes.ts) and a police car is sent; after the check it drives on and
// a fine is logged. Until then the window keeps the lorry even outside the buffer (Vehicles.keep), so
// a violation is never lost to the camera moving. The time from violation to standing is the measure
// the M5 test holds to STOP_LIMIT_S.
import { hashString, Rng } from '../../core/rng';
import type { SimWorld } from '../world';
import { BAN, type Freight } from './freight';
import type { NetworkData } from '../data/network';
import { SCENE_STOP, type Scene, type Scenes } from './scenes';
import { RULE_DRUNK, type Vehicles } from './vehicles';
import type { TrafficWindow } from './window';

/** Detection delay after a violation starts (s; estimate). */
const DETECT_MIN_S = 60;
const DETECT_SPAN_S = 240;
/** The M5 promise: a violation is stopped within this many agent seconds. */
export const STOP_LIMIT_S = 8 * 60;
/** Violations are looked for every this many ticks. */
const SCAN_TICKS = 5;

interface Pending {
  slot: number;
  id: number;
  vi: number;
  t0: number;
  at: number;
  scene: Scene | null;
}

export class Enforcement {
  violations = 0;
  /** Lorries barred from some zone in the window, and those without a permit (last scan; tools). */
  lorries = 0;
  noPermit = 0;
  stopped = 0;
  drunkStopped = 0;
  fines = 0;
  /** Violation to standing (s), the last few. */
  readonly delays: number[] = [];
  private readonly pending: Pending[] = [];
  private readonly rng = new Rng(hashString('enforcement'));

  constructor(private readonly net: NetworkData) {}

  /** True while vehicle slot has a violation the police have not dealt with yet. */
  pendingFor(slot: number): boolean {
    for (const p of this.pending) if (p.slot === slot) return true;
    return false;
  }

  tick(w: SimWorld, V: Vehicles, win: TrafficWindow, scenes: Scenes, t: number): void {
    const F = win.freight;
    const acc = this.net.access;
    if (w.tick % SCAN_TICKS === 0) {
      if (F && acc) this.scan(w, V, F, acc, t);
      this.scanDrunk(w, V, t);
    }
    for (let k = this.pending.length - 1; k >= 0; k--) {
      const p = this.pending[k]!;
      const i = p.vi;
      const alive = V.alive[i] && V.slot[i] === p.slot && w.agents.id[p.slot] === p.id;
      if (p.scene) {
        // pulled over: the stop counts once it stands; the scene ends after the check
        if (alive && V.v[i]! < 0.3 && p.at >= 0) {
          if (V.rule[i]! & RULE_DRUNK) this.drunkStopped++;
          else this.stopped++;
          this.delays.push(t - p.t0);
          if (this.delays.length > 20) this.delays.shift();
          p.at = -1;
        }
        if (!scenes.list.includes(p.scene)) {
          if (p.at < 0) this.fines++;
          if (alive) {
            V.keep[i] = 0;
            if (V.rule[i]! & RULE_DRUNK) {
              // the driver goes with the police; somebody sober takes the car on (simplified)
              V.rule[i] = V.rule[i]! & ~RULE_DRUNK;
              V.v0f[i] = 1;
            }
          }
          this.pending.splice(k, 1);
        }
        continue;
      }
      if (!alive) {
        // it left the network (a sink at its edge): the case is closed unseen
        this.pending.splice(k, 1);
        continue;
      }
      if (t < p.at) continue;
      // pull over: stop where it comfortably can
      const v = V.v[i]!;
      p.scene = scenes.open(w, V, win, SCENE_STOP, [i], t);
      V.hold[i] = Math.min(V.s[i]! + (v * v) / 4 + 2, win.linkLength(V.link[i]!) - 2);
    }
  }

  /** Drivers who have been drinking are noticed by their weaving, after the same delay as the lorries. */
  private scanDrunk(w: SimWorld, V: Vehicles, t: number): void {
    for (let i = 0; i < V.n; i++) {
      if (!V.alive[i] || V.keep[i] || !(V.rule[i]! & RULE_DRUNK)) continue;
      const slot = V.slot[i]!;
      V.keep[i] = 1;
      const at = t + DETECT_MIN_S + this.rng.next() * DETECT_SPAN_S;
      this.pending.push({ slot, id: w.agents.id[slot]!, vi: i, t0: t, at, scene: null });
    }
  }

  private scan(w: SimWorld, V: Vehicles, F: Freight, acc: Uint8Array, t: number): void {
    this.lorries = this.noPermit = 0;
    for (let i = 0; i < V.n; i++) {
      if (!V.alive[i] || V.keep[i] || !BAN[V.kind[i]!]) continue;
      const slot = V.slot[i]!;
      this.lorries++;
      if (!F.permit[slot]) this.noPermit++;
      if (!(acc[V.link[i]! >> 1]! & F.forbid(V.kind[i]!, slot))) continue;
      this.violations++;
      V.keep[i] = 1;
      const at = t + DETECT_MIN_S + this.rng.next() * DETECT_SPAN_S;
      this.pending.push({ slot, id: w.agents.id[slot]!, vi: i, t0: t, at, scene: null });
    }
  }

  stats(): Record<string, number> {
    const d = this.delays;
    return {
      violations: this.violations,
      lorriesInWindow: this.lorries,
      lorriesNoPermit: this.noPermit,
      violationsPending: this.pending.length,
      lorriesStopped: this.stopped,
      fines: this.fines,
      drunkStopped: this.drunkStopped,
      lastStopDelayS: d.length ? Math.round(d[d.length - 1]!) : -1,
      maxStopDelayS: d.length ? Math.round(Math.max(...d)) : -1,
    };
  }
}
