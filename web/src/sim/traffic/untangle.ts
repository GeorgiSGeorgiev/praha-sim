// Drives what knot.ts has found (M9 round 1, traffic step 8): a blocked group gets out in turn, one vehicle at a time,
// while the others of the group stand and leave it room and nobody new comes into the junction. What does not work out
// is given up, and the next search tries it with other lines, less room between the bodies and others of the group.
import type { SimWorld } from '../world';
import type { Acts } from './acts';
import type { JamCtx, JamPlanner } from './jam-plan';
import { Knot, MEMBERS, type Move } from './knot';
import type { Vehicles } from './vehicles';

/** Held up this long on its drive (s) they give up; a tram has this long to go on. */
const BLOCKED_S = 9;
const TRAM_S = 30;
/** Somebody has moved since it was looked at (m). */
const MOVED_M = 0.3;
/** Tries are counted for this long (s). */
const MEMORY_S = 180;
/** Groups driven at once, at most. */
const RUNS = 4;

interface Run {
  /** Vehicles (-1 a tram), agent slots and ids of the group. */
  i: Int32Array;
  slot: Int32Array;
  id: Uint32Array;
  n: number;
  moves: Move[];
  /** Room they keep to each other (m): less than was planned with. */
  room: number;
  at: number;
  t: number;
  /** Where the tram stood when its turn came. */
  x: number;
  z: number;
  nodes: number[];
}

export class Untangle {
  private readonly knot: Knot;
  private searching = false;
  private readonly spot = new Float64Array(MEMBERS * 2);
  private readonly runs: Run[] = [];
  /** Per vehicle: tries, and when the last was. */
  private readonly tries: Uint8Array;
  private readonly triedT: Float32Array;
  private t = 0;
  /** Stats: groups looked at, got out, no way found, given up; the most states looked at. */
  readonly n = { knots: 0, out: 0, none: 0, vain: 0, moves: 0, states: 0 };

  constructor(
    private readonly V: Vehicles,
    ctx: JamCtx,
    planner: JamPlanner,
    private readonly acts: Acts,
    /** The junction vehicle i stands in or before (-1 none). */
    private readonly nodeOf: (i: number) => number,
  ) {
    this.knot = new Knot(ctx, planner.R, (s, m, out) => planner.track(s, m, out));
    this.tries = new Uint8Array(V.cap);
    this.triedT = new Float32Array(V.cap).fill(-Infinity);
  }

  forget(i: number): void {
    this.tries[i] = 0;
  }

  /** The ring (agent slots) is looked at from now on; false when there is no use, or another is looked at. */
  begin(w: SimWorld, ring: Int32Array, n: number, bySlot: Int32Array): boolean {
    if (this.searching || this.runs.length >= RUNS) return false;
    let tries = 0;
    for (let q = 0; q < n; q++) {
      const i = bySlot[ring[q]!]!;
      if (i >= 0 && this.t - this.triedT[i]! < MEMORY_S) tries = Math.max(tries, this.tries[i]!);
    }
    const K = this.knot;
    this.n.knots++;
    if (!K.set(ring, n, tries)) {
      this.n.none++;
      this.tried(tries + 1);
      return false;
    }
    const P = w.agents.pos;
    for (let q = 0; q < K.n; q++) {
      this.spot[q * 2] = P[K.m[q]!.slot * 4]!;
      this.spot[q * 2 + 1] = P[K.m[q]!.slot * 4 + 2]!;
    }
    this.wanted = tries;
    return (this.searching = true);
  }
  private wanted = 0;

  private tried(n: number): void {
    for (let q = 0; q < this.knot.n; q++) {
      const i = this.knot.m[q]!.i;
      if (i < 0) continue;
      this.tries[i] = Math.min(250, n);
      this.triedT[i] = this.t;
    }
  }

  /** Nobody drives into a junction where a group gets out. */
  tick(w: SimWorld, dt: number, t: number, shut: (node: number) => void): void {
    this.t = t;
    for (let k = this.runs.length - 1; k >= 0; k--) {
      const r = this.runs[k]!;
      for (const n of r.nodes) shut(n);
      if (this.drive(w, r, dt)) this.runs.splice(k, 1);
    }
    if (!this.searching) return;
    const found = this.knot.search();
    if (!found) return;
    this.searching = false;
    this.n.states = Math.max(this.n.states, this.knot.looked);
    if (found < 0) {
      this.n.none++;
      this.tried(this.wanted + 1);
    } else this.set(w);
  }

  private set(w: SimWorld): void {
    const K = this.knot;
    const { V } = this;
    const P = w.agents.pos;
    for (let q = 0; q < K.n; q++) {
      const m = K.m[q]!;
      const far = Math.hypot(P[m.slot * 4]! - this.spot[q * 2]!, P[m.slot * 4 + 2]! - this.spot[q * 2 + 1]!);
      if (w.agents.id[m.slot] !== m.id || far > MOVED_M || (m.i >= 0 && V.man[m.i])) return; // (it has cleared)
    }
    const r: Run = {
      i: new Int32Array(K.n),
      slot: new Int32Array(K.n),
      id: new Uint32Array(K.n),
      n: K.n,
      moves: K.moves.slice(),
      room: K.room * 0.4,
      at: -1,
      t: 0,
      x: 0,
      z: 0,
      nodes: [],
    };
    for (let q = 0; q < K.n; q++) {
      const m = K.m[q]!;
      r.i[q] = m.i;
      r.slot[q] = m.slot;
      r.id[q] = m.id;
      if (m.i < 0) continue;
      V.man[m.i] = 2;
      const n = this.nodeOf(m.i);
      if (n >= 0 && !r.nodes.includes(n)) r.nodes.push(n);
    }
    this.tried(this.wanted + 1);
    this.n.moves += r.moves.length;
    this.runs.push(r);
  }

  /** The group goes on; true when it is over. */
  private drive(w: SimWorld, r: Run, dt: number): boolean {
    const { V, acts } = this;
    const P = w.agents.pos;
    for (let q = 0; q < r.n; q++) if (w.agents.id[r.slot[q]!] !== r.id[q]) return this.over(w, r, false);
    r.t += dt;
    if (r.at >= 0) {
      const m = r.moves[r.at]!;
      const i = r.i[m.k]!;
      if (i < 0) {
        const o = r.slot[m.k]! * 4;
        if (Math.hypot(P[o]! - r.x, P[o + 2]! - r.z) < m.plan.length - 1.5)
          return r.t > TRAM_S && this.over(w, r, false);
      } else if (!acts.done(i)) return acts.stood(i) > BLOCKED_S && this.over(w, r, false);
      else if (r.at + 1 < r.moves.length) {
        acts.end(V, i);
        V.man[i] = 2;
      }
    }
    if (++r.at >= r.moves.length) return this.over(w, r, true);
    const m = r.moves[r.at]!;
    r.t = 0;
    r.x = P[r.slot[m.k]! * 4]!;
    r.z = P[r.slot[m.k]! * 4 + 2]!;
    if (r.i[m.k]! >= 0 && !acts.start(V, r.i[m.k]!, m.plan, r.room)) return this.over(w, r, false);
    return false;
  }

  private over(w: SimWorld, r: Run, well: boolean): true {
    if (well) this.n.out++;
    else this.n.vain++;
    for (let q = 0; q < r.n; q++)
      if (r.i[q]! >= 0 && w.agents.id[r.slot[q]!] === r.id[q]) this.acts.end(this.V, r.i[q]!);
    return true;
  }

  /** Vehicle i is one of a group that gets out. */
  has(i: number): boolean {
    for (const r of this.runs) for (let q = 0; q < r.n; q++) if (r.i[q] === i) return true;
    return false;
  }
}
