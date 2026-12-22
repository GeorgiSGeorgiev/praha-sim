// Crossings trams and buses keep clear for a unit on a call (M6b): a queue of trams standing across a side
// street without a light let no engine in for minutes (Spálená at Ostrovní, 2026-12-22). A unit held
// at such a crossing by one asks here every tick (traffic/control.ts); transit vehicles that have not
// reached it yet wait short of it (transit/hold.ts), and once those across it have moved on it goes.

/** An asking older than this many ticks is over. */
const FRESH_TICKS = 2;
const MAX = 8;

export class KeepClear {
  readonly x = new Float64Array(MAX);
  readonly z = new Float64Array(MAX);
  private readonly tick = new Int32Array(MAX).fill(-1000);
  /** Newest asking: nothing to look for while it is old (the usual case). */
  private last = -1000;

  ask(x: number, z: number, tick: number): void {
    let k = 0;
    for (let j = 0; j < MAX; j++) {
      if (this.x[j] === x && this.z[j] === z) {
        k = j;
        break;
      }
      if (this.tick[j]! < this.tick[k]!) k = j;
    }
    this.x[k] = x;
    this.z[k] = z;
    this.tick[k] = this.last = tick;
  }

  any(tick: number): boolean {
    return tick - this.last <= FRESH_TICKS;
  }

  /** The slots of the askings: true while slot k's crossing is wanted. */
  wanted(k: number, tick: number): boolean {
    return tick - this.tick[k]! <= FRESH_TICKS;
  }

  get size(): number {
    return MAX;
  }
}
