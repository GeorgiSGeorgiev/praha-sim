// Enforcement (M5): a lorry without a permit on a link of a zone barred to it now (freight.ts) is
// a violation. The police learn of it after a delay (patrols and reports; DETECT_MIN_S plus up to
// DETECT_SPAN_S, an estimate: no free source gives detection times), and a police car goes after it
// (police-stops.ts); after the check it drives on and a fine is logged. Until then the window keeps the
// lorry even outside the buffer (Vehicles.keep), so a violation is never lost to the camera moving. Where
// no police car gets to it in GIVE_UP_S, nobody stops it: the fine comes by post. The time from violation
// to standing is the measure the M5 test holds to STOP_LIMIT_S.
import { hashString, Rng } from '../../core/rng';
import type { SimWorld } from '../world';
import { BAN, type Freight } from './freight';
import type { NetworkData } from '../data/network';
import type { PoliceStops } from './police-stops';
import type { Scene } from './scene-types';
import { RULE_DRUNK, type Vehicles } from './vehicles';
import type { TrafficWindow } from './window';

/** Detection delay after a violation starts (s; estimate). */
const DETECT_MIN_S = 60;
const DETECT_SPAN_S = 240;
/** The M5 promise: a violation is stopped within this many agent seconds. */
export const STOP_LIMIT_S = 8 * 60;
/** With no police car near it is looked for again after this long, and in all for so long (s). */
const AGAIN_S = 2;
const GIVE_UP_S = 150;
/** Violations are looked for every this many ticks. */
const SCAN_TICKS = 5;

interface Pending {
  slot: number;
  id: number;
  vi: number;
  t0: number;
  at: number;
  /** When the police began to look for a car to send (NaN: not yet). */
  since: number;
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
  /** Cases closed without a stop: no police car got there in time. */
  byPost = 0;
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

  tick(w: SimWorld, V: Vehicles, win: TrafficWindow, stops: PoliceStops, owner: number, t: number): void {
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
        // stopped once it stands with the police behind it
        if (alive && p.scene.secured && p.at >= 0) {
          if (V.rule[i]! & RULE_DRUNK) this.drunkStopped++;
          else this.stopped++;
          this.delays.push(t - p.t0);
          if (this.delays.length > 20) this.delays.shift();
          p.at = -1;
        }
        if (!Number.isNaN(p.scene.done)) {
          if (p.at < 0) this.fines++;
          else this.byPost++;
          this.close(V, F, k, !!alive, p.at < 0);
        }
        continue;
      }
      if (!alive) {
        // it left the network (a sink at its edge): the case is closed unseen
        this.pending.splice(k, 1);
        continue;
      }
      if (t < p.at) continue;
      // (one that parks, stands at an accident or drives out of a jam is left alone meanwhile)
      if (V.hold[i] !== Infinity || V.park[i]! >= 0 || V.crash[i] || V.man[i]) continue;
      if (Number.isNaN(p.since)) p.since = t;
      p.scene = stops.start(w, V, win, owner, i, t);
      if (p.scene) continue;
      p.at = t + AGAIN_S;
      if (t > p.since + GIVE_UP_S) {
        this.byPost++;
        this.close(V, F, k, true, false);
      }
    }
  }

  /** Case k is over: its vehicle is an ordinary one again. */
  private close(V: Vehicles, F: Freight | null, k: number, alive: boolean, checked: boolean): void {
    const i = this.pending[k]!.vi;
    this.pending.splice(k, 1);
    if (!alive) return;
    V.keep[i] = 0;
    if (V.rule[i]! & RULE_DRUNK) {
      // the driver goes with the police; somebody sober takes the car on (simplified). (Not found: they sober up,
      // or the police would look for them again at once.)
      V.rule[i] = V.rule[i]! & ~RULE_DRUNK;
      if (checked) V.v0f[i] = 1;
    } else if (F) F.permit[V.slot[i]!] = 1; // (not stopped twice for the same drive)
  }

  /** Vehicle i is wanted by the police from now on (tools and tests). */
  order(w: SimWorld, V: Vehicles, i: number, t: number): void {
    const slot = V.slot[i]!;
    V.keep[i] = 1;
    this.pending.push({ slot, id: w.agents.id[slot]!, vi: i, t0: t, at: t, since: NaN, scene: null });
  }

  /** Drivers who have been drinking are noticed by their weaving, after the same delay as the lorries. */
  private scanDrunk(w: SimWorld, V: Vehicles, t: number): void {
    for (let i = 0; i < V.n; i++) {
      if (!V.alive[i] || V.keep[i] || !(V.rule[i]! & RULE_DRUNK)) continue;
      const slot = V.slot[i]!;
      V.keep[i] = 1;
      const at = t + DETECT_MIN_S + this.rng.next() * DETECT_SPAN_S;
      this.pending.push({ slot, id: w.agents.id[slot]!, vi: i, t0: t, at, since: NaN, scene: null });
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
      this.pending.push({ slot, id: w.agents.id[slot]!, vi: i, t0: t, at, since: NaN, scene: null });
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
      finesByPost: this.byPost,
      lastStopDelayS: d.length ? Math.round(d[d.length - 1]!) : -1,
      maxStopDelayS: d.length ? Math.round(Math.max(...d)) : -1,
    };
  }
}
