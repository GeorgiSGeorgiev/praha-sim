// Everybody gets a turn (M9 round 1, traffic step 7). Where a jammed main road crept past without end, or two streams
// took the room behind a junction in turn, a car from the side stood at its line for as long as the jam went on: nobody
// in it broke a rule, and nobody ever let it in. Now who has stood first at its line for a while is next: those whose
// ways cross its own, or who go for the room it waits for, hold back at their lines until it is in. One at a junction
// at a time; trams, buses, lights and people keep their right.
import type { Move, Moves } from './moves';
import { long } from './moves';
import type { Vehicles } from './vehicles';

/** Who has asked in vain for this long (s) is next. */
const TURN_S = 30;
/** It has stopped asking when it was not heard for this long (s): it drives, or something else holds it. */
const HEARD_S = 0.6;
/** It waits on, though it could not ask for so long (s): a red light, or a jam being cleared there. */
const PAUSE_S = 60;

export class FairTurn {
  /** Per junction: who is next (-1 nobody), when it was last heard, its way, and whether there is room behind it. */
  private readonly who: Int32Array;
  private readonly at: Float64Array;
  private readonly way: Int32Array;
  private readonly room: Uint8Array;
  /** Per vehicle: since when it asks, and when it last did. */
  private readonly since: Float64Array;
  private readonly last: Float64Array;
  private readonly where: Int32Array;
  /** Turns given (stats). */
  given = 0;

  constructor(
    junctions: number,
    private readonly V: Vehicles,
    private readonly moves: Moves,
  ) {
    this.who = new Int32Array(junctions).fill(-1);
    this.at = new Float64Array(junctions).fill(-HEARD_S);
    this.way = new Int32Array(junctions);
    this.room = new Uint8Array(junctions);
    this.since = new Float64Array(V.cap);
    this.last = new Float64Array(V.cap).fill(-Infinity);
    this.where = new Int32Array(V.cap).fill(-1);
  }

  forget(i: number): void {
    this.last[i] = -Infinity;
  }

  /** Vehicle i, standing at its line before junction c, wants to go way m and may not; `room`: there is, behind it. */
  ask(c: number, i: number, m: Move, t: number, room: boolean): void {
    if (t - this.last[i]! > PAUSE_S || this.where[i] !== m.entry) this.since[i] = t;
    this.where[i] = m.entry;
    this.last[i] = t;
    if (t - this.since[i]! < TURN_S) return;
    if (this.who[c] !== i) {
      if (this.now(c, t) >= 0) return;
      this.who[c] = i;
      this.given++;
    }
    this.at[c] = t;
    this.way[c] = m.id;
    this.room[c] = room ? 1 : 0;
  }

  private now(c: number, t: number): number {
    const i = this.who[c]!;
    return i >= 0 && this.V.alive[i] && t - this.at[c]! < HEARD_S ? i : -1;
  }

  has(c: number, i: number, t: number): boolean {
    return this.who[c] === i && this.now(c, t) === i;
  }

  /** Whom vehicle j, going way m, holds back for (-1: nobody). */
  before(c: number, j: number, m: Move, t: number): number {
    const i = this.now(c, t);
    if (i < 0 || i === j) return -1;
    const mi = this.moves.list[this.way[c]!]!;
    if (mi.entry === m.entry) return -1;
    const same = mi.outLane === m.outLane && mi.chain.at(-1) === m.chain.at(-1);
    // (no room behind it yet: only those who would take that)
    if (!this.room[c]) return same ? i : -1;
    return same || this.moves.meet(m, mi, long(this.V, j), long(this.V, i)) ? i : -1;
  }
}
