// Cars that get out of a trap by themselves (user 2026-12-22: "trapped cars between fire engines disappear.
// It may be better if they try to escape if there is enough space around them"). A car boxed in behind a
// standing unit (cars that wait for each other: jams.ts) looks for a line past what
// stands before it like a unit on a call does (ways.ts): over the other lane or, at walking pace, along the
// kerb where nobody walks, backing up a little first where it stands too close to swing out. Once past, it
// is an ordinary car again. One that finds no way waits (patient.ts).
import { isUnitKind } from '../kinds';
import type { SimWorld } from '../world';
import type { Vehicles } from './vehicles';
import type { Ways } from './ways';

/** It looks for a way out after standing this long (s), again after this long when there was none. */
const AFTER_S = 3;
const AGAIN_S = 12;
/** It gives up after standing this long meanwhile (s), and at the latest after this long (s). */
const GIVE_UP_S = 9;
const LONGEST_S = 60;
/** Past what held it: this far on (m), back near its own lane (m). */
const PAST_M = 8;
const NEAR_M = 0.35;
/** Speed of a car on its way out (m/s). */
export const ESCAPE_V = 3;
/** Cars looking for a way out at once, at most (each costs as much as a unit on a call). */
const MOST = 6;

export class Escape {
  /** Per vehicle: seconds on its way out, seconds stood meanwhile, metres driven; and when it may look again. */
  private readonly on: Float32Array;
  private readonly stood: Float32Array;
  private readonly driven: Float32Array;
  private readonly again: Float32Array;
  private now = 0;
  private busy = 0;
  /** Cars that looked for a way out, and that got out (stats). */
  tried = 0;
  out = 0;

  constructor(
    private readonly ways: Ways,
    capacity: number,
  ) {
    this.on = new Float32Array(capacity);
    this.stood = new Float32Array(capacity);
    this.driven = new Float32Array(capacity);
    this.again = new Float32Array(capacity).fill(-Infinity);
  }

  /** Before the vehicles of a tick: agent time t. */
  begin(t: number): void {
    this.now = t;
    this.count = 0;
  }
  private count = 0;

  /** Vehicle i, no unit, is told to look for a way out; false while it may not (it tried lately). */
  ask(V: Vehicles, i: number): boolean {
    if (V.esc[i]) return true;
    if (this.again[i]! > this.now || this.busy >= MOST) return false;
    if (isUnitKind(V.kind[i]!) || V.hold[i] !== Infinity || V.park[i]! >= 0 || V.crash[i] || V.far[i])
      return false;
    V.esc[i] = 1;
    this.on[i] = this.stood[i] = this.driven[i] = 0;
    this.busy++;
    this.tried++;
    return true;
  }

  /** One tick of ordinary vehicle i; `patient`: it waits right behind one that stands held. True while it is on its way out. */
  tick(w: SimWorld, V: Vehicles, i: number, patient: boolean): boolean {
    if (!V.esc[i]) {
      if (!patient || V.stopT[i]! < AFTER_S || (w.tick + i) % 5 !== 0) return false;
      if (!this.ask(V, i)) return false;
    }
    this.count++;
    this.busy = Math.max(this.busy, this.count);
    this.on[i] = this.on[i]! + w.dt;
    this.driven[i] = this.driven[i]! + V.v[i]! * w.dt;
    this.stood[i] = V.v[i]! < 0.2 ? this.stood[i]! + w.dt : 0;
    this.ways.tick(w, V, i);
    // (back in its lane in fact, not only on its way there: beside what it passed it cut in)
    const back = Math.abs(V.shift[i]!) < NEAR_M && Math.abs(this.ways.off(V, i)) < NEAR_M;
    const past = this.driven[i]! > PAST_M && V.obs[i]! > PAST_M && back;
    if (past) this.out++;
    else if (this.stood[i]! < GIVE_UP_S && this.on[i]! < LONGEST_S) return true;
    this.end(V, i);
    return false;
  }

  private end(V: Vehicles, i: number): void {
    V.esc[i] = 0;
    this.again[i] = this.now + AGAIN_S;
    this.ways.forget(V, i);
    V.sidestep[i] = 1;
  }

  /** After the vehicles of a tick. */
  done(): void {
    this.busy = this.count;
  }
}
