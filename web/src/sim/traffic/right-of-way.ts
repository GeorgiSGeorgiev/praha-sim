// Who goes first at a junction (M9 round 1, traffic step 4). It replaces give-way rules that looked only at the class
// and direction of a street, a list of turns that may go together, and time-outs after which a car went anyway.
// - A car goes into a junction only with its way granted. A grant lasts from shortly before the stop line until its rear
//   has left the stretch where the other's way meets it (moves.ts). Who holds a grant is waited for, unless one of the
//   two is through before the other gets there.
// - Without a green light, cars that have priority are let through first even before they have a grant: those on the
//   bigger road (signs), else those from the right, and those coming towards a car that turns left. Whether there is
//   time is reckoned from their speed and distance and from how long this car, with its length, needs to get through.
// - A car with priority that stands and cannot go is not waited for. Where each waits for the next (four cars from four
//   sides), the one that has waited longest goes: it gets its grant, and with that the others wait for it. There is
//   always exactly one, and it keeps its turn.
import type { SimWorld } from '../world';
import { IDM } from './idm';
import { type Junctions, TURN_BACK, TURN_LEFT } from './junctions';
import type { Links } from './links';
import { type Move, type Moves, long, NEVER } from './moves';
import { GREEN, type Signals } from './signals';
import type { StandBack } from './stand-back';
import type { Vehicles } from './vehicles';
import type { TrafficWindow } from './window';

/** Grants held per junction at once. */
const SLOTS = 24;
/** A car sets off with about this acceleration (m/s²), and turns at up to this speed (m/s). */
const SETOFF_A = 1.1;
const TURN_V = 7;
/** Time left between two cars whose ways cross (s): least, and by how much drivers differ; after a long wait. */
const MARGIN_S = 0.9;
const MARGIN_VARY_S = 0.8;
const MARGIN_WAITED_S = 0.5;
const WAITED_S = 20;
/** One car follows another into the junction behind it where their ways meet with this much room (m). */
const BEHIND_M = 3;
/** ... and the car behind is not to brake harder than this (m/s²). */
const GENTLE_B = 1.5;
/** A driver sets off this long after the way is clear (s): least, and by how much they differ. */
const REACT_S = 0.4;
const REACT_VARY_S = 0.6;
/** A car with priority standing for longer than this is not about to go (s). */
const STANDS_S = 1.5;
/** A grant not used in this time is given back (s). */
const UNUSED_S = 4;
/** Standing in the junction this long (s), only the place it stands on is taken. */
const HELD_S = 2;
/** Traffic with priority is looked for this far back (m) and at most so many cars a lane. */
const BACK_M = 90;
const PER_LANE = 4;
/** Who waited this long (s) is let in by slow traffic (below this speed, m/s) that can stop gently. */
const COURTESY_S = 8;
const COURTESY_V = 4;

/** Seconds to drive `d` metres from speed v, speeding up by `a` to `top`. */
export function timeFor(d: number, v: number, a: number, top: number): number {
  if (d <= 0) return 0;
  if (v >= top) return d / Math.max(v, 0.5);
  const s = (top * top - v * v) / (2 * a);
  return d <= s ? (Math.sqrt(v * v + 2 * a * d) - v) / a : (top - v) / a + (d - s) / top;
}

/** A number in [0, 1) of its own for each driver. */
export const nature = (id: number): number => ((Math.imul(id, 0x9e3779b1) >>> 8) % 1000) / 1000;

export class RightOfWay {
  private readonly veh: Int32Array;
  private readonly way: Int32Array;
  private readonly since: Float32Array;
  private readonly count: Uint8Array;
  /** Per vehicle: when it may set off with the grant it has (s), and its way through the junction ahead. */
  private readonly goAt: Float64Array;
  private readonly cached: Int32Array;
  /** Approaches of each junction (by cluster). */
  private readonly entStart: Int32Array;
  private readonly entList: Int32Array;
  private readonly chain = new Int32Array(3);
  /** The vehicle the last `free` or `clear` waits for (-1 unknown), and whether it has priority (else: is in the way). */
  holder = -1;
  constructor(
    private readonly V: Vehicles,
    private readonly L: Links,
    private readonly J: Junctions,
    private readonly sig: Signals,
    private readonly win: TrafficWindow,
    readonly moves: Moves,
    private readonly back: StandBack,
    private readonly counters: { courtesy: number },
  ) {
    const N = J.cluster.length;
    this.veh = new Int32Array(N * SLOTS);
    this.way = new Int32Array(N * SLOTS);
    this.since = new Float32Array(N * SLOTS);
    this.count = new Uint8Array(N);
    this.goAt = new Float64Array(V.cap);
    this.cached = new Int32Array(V.cap).fill(-1);
    const start = new Int32Array(N + 1);
    for (let l = 0; l < L.n; l++) if (L.valid[l] && J.entry(l)) start[J.cluster[L.to[l]!]! + 1]!++;
    for (let n = 0; n < N; n++) start[n + 1]! += start[n]!;
    this.entStart = start.slice();
    this.entList = new Int32Array(start[N]!);
    for (let l = 0; l < L.n; l++)
      if (L.valid[l] && J.entry(l)) this.entList[start[J.cluster[L.to[l]!]!]!++] = l;
  }

  /** How far before the end of link l its cars wait (m). */
  lineOf(l: number): number {
    const c = this.J.cluster[this.L.to[l]!]!;
    return this.back.of(l, this.entList, this.entStart[c]!, this.entStart[c + 1]!);
  }

  /** The way of vehicle i, on approach l, through the junction ahead (null: it does not know yet, or drives out). */
  ahead(w: SimWorld, i: number, l: number, hour: number): Move | null {
    const { V, J, chain } = this;
    if (V.next[i]! < 0) return null;
    let n = 1;
    chain[0] = V.next[i]!;
    if (J.internal(chain[0])) {
      if (V.next2[i] === -1) V.next2[i] = this.win.nextOf(w, V, i, chain[0], hour);
      if (V.next2[i]! >= 0) {
        chain[n++] = V.next2[i]!;
        if (J.internal(chain[1]!)) {
          if (V.next3[i] === -1) V.next3[i] = this.win.nextOf(w, V, i, chain[1]!, hour);
          if (V.next3[i]! >= 0) chain[n++] = V.next3[i]!;
        }
      }
    }
    const had = this.cached[i]!;
    if (had >= 0) {
      const m = this.moves.list[had]!;
      if (m.entry === l && m.lane === V.lane[i] && m.chain.length === n) {
        let k = 0;
        while (k < n && m.chain[k] === chain[k]) k++;
        if (k === n) return m;
      }
    }
    const m = this.moves.get(l, V.lane[i]!, chain, n);
    this.cached[i] = m.id;
    return m;
  }

  /** Slot of vehicle i's grant at junction c, or -1. */
  private slot(c: number, i: number): number {
    const o = c * SLOTS;
    for (let k = o + this.count[c]! - 1; k >= o; k--) if (this.veh[k] === i) return k;
    return -1;
  }

  has(c: number, i: number): boolean {
    return this.slot(c, i) >= 0;
  }

  private drop(c: number, k: number): void {
    const z = c * SLOTS + --this.count[c]!;
    this.veh[k] = this.veh[z]!;
    this.way[k] = this.way[z]!;
    this.since[k] = this.since[z]!;
  }

  /** Vehicle i has way m through junction c from now on. */
  take(c: number, i: number, m: Move, t: number, react = 0): void {
    let k = this.slot(c, i);
    if (k < 0) {
      if (this.count[c]! >= SLOTS) return;
      k = c * SLOTS + this.count[c]!++;
      this.since[k] = t;
      this.goAt[i] = t + react;
    }
    this.veh[k] = i;
    this.way[k] = m.id;
  }

  /** Vehicle i waits at its stop line after all. */
  giveBack(c: number, i: number): void {
    const k = this.slot(c, i);
    if (k >= 0) this.drop(c, k);
  }

  /** Seconds a driver takes to set off, standing. */
  react(i: number): number {
    return REACT_S + REACT_VARY_S * nature(this.V.slot[i]! * 31 + 7);
  }

  /** It has its grant but has not reacted yet. */
  reacting(i: number, t: number): boolean {
    return t < this.goAt[i]!;
  }

  /** Vehicle i drives from link l onto n: if that is within a junction and it has no grant for this way, it has one now. */
  entered(i: number, l: number, n: number, t: number): void {
    const { J, L, chain, moves } = this;
    if (!J.isJunction[L.to[l]!]) return;
    const c = J.cluster[L.to[l]!]!;
    const k = this.slot(c, i);
    chain[0] = n;
    if (k >= 0) {
      const m = moves.list[this.way[k]!]!;
      if (m.chain.includes(n)) return;
      if (m.chain.at(-1) === l && m.chain.length < 6) {
        const on = [...m.chain, n];
        this.way[k] = moves.get(m.entry, m.lane, on, on.length).id;
        return;
      }
    }
    this.take(c, i, moves.get(l, this.V.lane[i]!, chain, 1), t);
  }

  /**
   * Whether vehicle i can go way m through junction c without coming near anybody who has a grant. Grants whose holder
   * is through are dropped on the way.
   */
  free(c: number, i: number, m: Move, t: number): boolean {
    const { V, moves } = this;
    const o = c * SLOTS;
    let ok = true;
    for (let k = o + this.count[c]! - 1; k >= o; k--) {
      const j = this.veh[k]!;
      if (j === i) continue;
      const mj = moves.list[this.way[k]!]!;
      const at = V.alive[j] ? moves.along(V, j, mj) : NEVER;
      const still = V.stopT[j]!;
      if (
        at - V.len[j]! > mj.end ||
        // (it did not go: something else holds it)
        (at < mj.from && still > 0 && t > Math.max(this.goAt[j]!, this.since[k]!) + UNUSED_S)
      ) {
        this.drop(c, k);
        continue;
      }
      // (one driven out of a jam by a plan, or in a crash: its body is watched, not its way)
      if (!ok || V.man[j] || V.crash[j]) continue;
      if (this.pass(i, m, j, mj, at, at > mj.from + 0.5 && still > HELD_S)) continue;
      ok = false;
      this.holder = j;
    }
    return ok;
  }

  /** i and j can both go: their ways do not meet, or one is through before the other comes. */
  private pass(i: number, m: Move, j: number, mj: Move, at: number, held: boolean): boolean {
    const { V, L } = this;
    if (m.entry === mj.entry && m.lane === mj.lane) return true; // one behind the other
    const x = this.moves.meet(m, mj, long(V, i), long(V, j));
    if (!x) return true;
    const rear = at - V.len[j]!;
    const me = this.moves.along(V, i, m);
    // it is past: or, going the same way from there, far enough ahead to be followed
    if (rear > (x.merge ? Math.min(x.b0 + BEHIND_M, x.b1) : x.b1)) return true;
    // it stands: only where it stands is taken
    if (held) return at < x.b0 - 0.5;
    const vj = V.v[j]!;
    const vi = V.v[i]!;
    const margin = this.margin(i);
    // it is through before I come
    const till = x.merge ? Math.min(x.b0 + BEHIND_M, x.b1) - rear : x.b1 - rear;
    if (vj > 1.5 && till / vj + margin < timeFor(x.a0 - me, vi, SETOFF_A, L.speed[m.entry]!)) return true;
    // I am through before it comes
    return this.before(i, m, me, vi, x.a0, x.a1, x.merge, x.b0 - at, vj, L.speed[mj.entry]!, margin);
  }

  private margin(i: number): number {
    if (this.V.wait[i]! > WAITED_S) return MARGIN_WAITED_S;
    return MARGIN_S + MARGIN_VARY_S * nature(this.V.slot[i]!);
  }

  /** i, at `me` on its way, has left the stretch a0 to a1 before a car `d` metres before it at speed vj gets there. */
  private before(
    i: number,
    m: Move,
    me: number,
    vi: number,
    a0: number,
    a1: number,
    merge: boolean,
    d: number,
    vj: number,
    vmax: number,
    margin: number,
  ): boolean {
    if (d <= 0) return false;
    const to = (merge ? Math.min(a0 + BEHIND_M, a1) : a1) + this.V.len[i]! - me;
    const top = Math.max(Math.min(this.L.speed[m.entry]!, TURN_V), vi);
    let need = timeFor(to, vi, SETOFF_A, top) + margin;
    if (merge) {
      // and it is then not to run up on me
      const mine = Math.min(Math.sqrt(vi * vi + 2 * SETOFF_A * Math.max(to, 0)), top);
      const over = vj - mine;
      if (over > 0) need += over / (2 * GENTLE_B) + 0.5;
    }
    return timeFor(d, vj, IDM.a, Math.max(vj, vmax)) > need;
  }

  /** Whether the traffic that has priority over vehicle i, going way m from l through junction c, leaves it time to go. */
  clear(c: number, i: number, l: number, m: Move, turn: number, t: number): boolean {
    for (let k = this.entStart[c]!; k < this.entStart[c + 1]!; k++) {
      const e = this.entList[k]!;
      if (e === l || (e ^ 1) === m.chain[m.chain.length - 1]) {
        if (e === l) continue;
      }
      const p = this.priority(l, turn, e);
      if (p === 0) continue;
      if (this.sig.on(this.L, e) && this.sig.state(e, t, 0) !== GREEN) continue;
      if (!this.gap(i, m, e, e, 0, p === 1, 2)) return false;
    }
    return true;
  }

  /** 0: approach e waits for l; 1: l waits for all from e; 2: l, turning left, waits for those from e that do not. */
  private priority(l: number, turn: number, e: number): number {
    const { L, J } = this;
    if (L.cls[e]! > L.cls[l]!) return 0;
    if (J.facing(l, e)) return turn === TURN_LEFT || turn === TURN_BACK ? 2 : L.cls[e]! < L.cls[l]! ? 1 : 0;
    if (L.cls[e]! < L.cls[l]!) return 1;
    return J.fromRight(l, e) ? 1 : 0;
  }

  /** The cars on link q (`on` metres before the end of approach e, or on it) leave vehicle i the time it needs. */
  private gap(i: number, m: Move, e: number, q: number, on: number, all: boolean, deep: number): boolean {
    const { V, L, J, moves } = this;
    const me = moves.along(V, i, m);
    const vi = V.v[i]!;
    const margin = this.margin(i);
    const li = long(V, i);
    const vmax = L.speed[e]!;
    for (let lane = 0; lane < L.lanes[q]!; lane++) {
      const key = L.laneBase[q]! + lane;
      const lo = V.laneStart[key]!;
      const hi = V.laneStart[key + 1]!;
      for (let r = hi - 1; r >= lo && r >= hi - PER_LANE; r--) {
        const j = V.order[r]!;
        if (!V.alive[j] || V.link[j] !== q || V.man[j] || V.crash[j] || V.park[j]! >= 0) continue;
        const at = V.s[j]! - L.length[q]! - on;
        if (-at > BACK_M) break;
        const vj = V.v[j]!;
        // (not chosen yet where it goes, or on a link before the approach: it is taken to cross)
        const first = q === e ? V.next[j]! : -1;
        const mj = first >= 0 ? this.known(j, e) : null;
        let b0 = 0;
        if (mj) {
          if (!all && J.turnsLeft(e, mj.chain[mj.chain.length - 1]!)) continue;
          const x = moves.meet(m, mj, li, long(V, j));
          if (!x) continue;
          b0 = x.b0;
          if (vj < 0.5 && !this.goes(i, j)) continue;
          if (this.before(i, m, me, vi, x.a0, x.a1, x.merge, b0 - at, vj, vmax, margin)) break;
          // it is through before I come
          const out = (x.merge ? Math.min(b0 + BEHIND_M, x.b1) : x.b1) + V.len[j]! - at;
          if (vj > 1.5 && out / vj + margin < timeFor(x.a0 - me, vi, SETOFF_A, L.speed[m.entry]!)) continue;
        } else {
          if (vj < 0.5) continue;
          if (this.before(i, m, me, vi, 0, m.end, false, b0 - at, vj, vmax, margin)) break;
        }
        // slow traffic lets one in that has waited long
        if (V.wait[i]! > COURTESY_S && vj < COURTESY_V && b0 - at > (vj * vj) / (2 * GENTLE_B) + 3) {
          this.counters.courtesy++;
          continue;
        }
        this.holder = j;
        return false;
      }
    }
    // a short approach: those about to drive onto it count too
    const far = on + L.length[q]!;
    if (deep > 0 && far < BACK_M / 2) {
      const b = L.from[q]!;
      for (let k = L.inStart[b]!; k < L.inStart[b + 1]!; k++) {
        const p = L.inList[k]!;
        if (!L.valid[p] || p === (q ^ 1) || p === m.entry) continue;
        const key = L.laneBase[p]!;
        const top = V.laneStart[key + L.lanes[p]!]!;
        let any = false;
        for (let r = V.laneStart[key]!; r < top && !any; r++) any = V.next[V.order[r]!] === q;
        if (any && !this.gap(i, m, e, p, far, all, deep - 1)) return false;
      }
    }
    return true;
  }

  /** The way of vehicle j, whose next link is chosen, from approach e; the links after it only if it knows them. */
  private known(j: number, e: number): Move {
    const { V, J, chain } = this;
    let n = 1;
    chain[0] = V.next[j]!;
    if (J.internal(chain[0]) && V.next2[j]! >= 0) {
      chain[n++] = V.next2[j]!;
      if (J.internal(chain[1]!) && V.next3[j]! >= 0) chain[n++] = V.next3[j]!;
    }
    return this.moves.get(e, V.lane[j]!, chain, n);
  }

  /** Vehicle j, standing, with priority over i, goes before it. */
  private goes(i: number, j: number): boolean {
    const V = this.V;
    if (V.stopT[j]! < STANDS_S) return true;
    // (one that waits for somebody else does not go now; two that wait for each other: who has waited longer)
    if (V.whySlot[j] !== V.slot[i]) return false;
    const [a, b] = [V.wait[i]!, V.wait[j]!];
    return a < b || (a === b && i > j);
  }
}
