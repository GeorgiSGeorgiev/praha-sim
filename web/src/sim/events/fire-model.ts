// Building fire dynamics (M6, docs/m6-plan.md Part 4): per building a heat 0–1 and the fuel left.
// Heat grows logistically up to the fuel (a flat fire is fully developed in about 8 min), fire-fighting
// takes it down at a rate per working unit, and the fuel burns away so an unfought fire still ends.
// Every SPREAD_EVERY_S a burning building may set a neighbour alight through a shared wall, with a
// probability ∝ heat × shared wall / the neighbour's perimeter, less while units fight it. All numbers
// are estimates (data/curated/emergency_rules.yaml, rule-fire-response-assumptions: a flat fire is
// contained in 20–40 min, about 3 % of building fires spread to the next house).
// O(burning buildings) per tick, no allocations.
import type { Rng } from '../../core/rng';
import type { FireData } from '../data/fire';

/** States per building. */
export const FS = { none: 0, burning: 1, damaged: 2 } as const;

/** Heat at ignition. */
export const IGNITE_HEAT = 0.05;
/** Logistic growth rate (1/s): 0.05 → 0.9 in about 8 min. */
export const GROWTH = 0.0107;
/** Fuel burnt per second at full heat: an unfought fire burns out in about 1.5 h. */
export const BURN = 1 / 5400;
/** Fuel burns at least at this heat (so it runs out), and once it is gone the embers die at EMBER_DECAY/s. */
const FUEL_FLOOR = 0.1;
const EMBER_DECAY = 0.002;
/** Heat taken down per second by one working engine (a ladder counts half). */
export const SUPPRESS = 0.00125;
/** Below this the fire is out. */
export const OUT_HEAT = 0.02;
/** Spread check interval (s), the heat a building must have to spread, and the scale. */
export const SPREAD_EVERY_S = 10;
export const SPREAD_HEAT = 0.4;
export const SPREAD_K = 0.0019;
/** While units fight it, spread is this much less likely (they protect the neighbours). */
export const SPREAD_FOUGHT = 0.25;

export class FireModel {
  readonly n: number;
  readonly state: Uint8Array;
  readonly heat: Float32Array;
  readonly fuel: Float32Array;
  /** Effective units working on the building this tick (set by the system). */
  readonly attack: Float32Array;
  /** The event a building belongs to (fire.ts), -1 none. */
  readonly event: Int32Array;
  /** Burning building indices. */
  readonly burning: number[] = [];
  private spreadT = 0;
  /** Buildings lit by spread since start, and fires that went out. */
  spread = 0;
  out = 0;

  constructor(readonly d: FireData) {
    const n = d.id.length;
    this.n = n;
    this.state = new Uint8Array(n);
    this.heat = new Float32Array(n);
    this.fuel = new Float32Array(n);
    this.attack = new Float32Array(n);
    this.event = new Int32Array(n).fill(-1);
  }

  /** Sets building b alight (false when it is burning or still damaged). */
  ignite(b: number, event: number): boolean {
    if (b < 0 || b >= this.n || this.state[b] !== FS.none) return false;
    this.state[b] = FS.burning;
    this.heat[b] = IGNITE_HEAT;
    this.fuel[b] = 1;
    this.attack[b] = 0;
    this.event[b] = event;
    this.burning.push(b);
    return true;
  }

  /** Repaired: the building can burn again. */
  repair(b: number): void {
    if (this.state[b] !== FS.damaged) return;
    this.state[b] = FS.none;
    this.heat[b] = 0;
    this.event[b] = -1;
  }

  /**
   * Advances dt s. `onSpread(from, to)` is called for each building lit by spread (it must ignite it);
   * `onOut(b)` when one goes out. Both are bound once by the caller (no closures per tick).
   */
  step(dt: number, rng: Rng, onSpread: (from: number, to: number) => void, onOut: (b: number) => void): void {
    const B = this.burning;
    for (let k = B.length - 1; k >= 0; k--) {
      const b = B[k]!;
      let h = this.heat[b]!;
      const f = Math.max(0, this.fuel[b]! - (h + FUEL_FLOOR) * BURN * dt);
      this.fuel[b] = f;
      h += (GROWTH * h * (f - h) - SUPPRESS * this.attack[b]! - (f > 0 ? 0 : EMBER_DECAY)) * dt;
      if (h < OUT_HEAT) {
        this.heat[b] = 0;
        this.state[b] = FS.damaged;
        B[k] = B[B.length - 1]!;
        B.pop();
        this.out++;
        onOut(b);
      } else this.heat[b] = Math.min(1, h);
    }
    this.spreadT += dt;
    if (this.spreadT < SPREAD_EVERY_S) return;
    this.spreadT -= SPREAD_EVERY_S;
    const d = this.d;
    const n0 = B.length;
    for (let k = 0; k < n0; k++) {
      const b = B[k]!;
      const h = this.heat[b]!;
      if (h < SPREAD_HEAT) continue;
      const fought = this.attack[b]! > 0 ? SPREAD_FOUGHT : 1;
      for (let j = d.nbStart[b]!; j < d.nbStart[b + 1]!; j++) {
        const nb = d.nb[j]!;
        if (this.state[nb] !== FS.none) continue;
        const perim = 4 * Math.sqrt(Math.max(d.area[nb]!, 15));
        if (rng.next() < SPREAD_K * h * fought * (d.shared[j]! / perim)) {
          this.spread++;
          onSpread(b, nb);
        }
      }
    }
  }
}
