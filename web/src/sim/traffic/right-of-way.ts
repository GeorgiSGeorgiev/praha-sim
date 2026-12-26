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
import { IDM } from './idm';
import { FairTurn } from './fair-turn';
import { Grants, nature, SLOTS, timeFor } from './grants';
import { type Junctions, TURN_BACK, TURN_LEFT, TURN_STRAIGHT } from './junctions';
import type { Links } from './links';
import { type Meet, type Move, type Moves, long, NEVER } from './moves';
import { GREEN, type Signals } from './signals';
import { entersRing, onRound, roomInRing, Zip } from './roundabouts';
import type { StandBack } from './stand-back';
import { type Vehicles, WHY_PERSON, WHY_ZIP } from './vehicles';
import { TransitWay } from './transit-way';
import type { TrafficWindow } from './window';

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
/** ... with this much, when it is this one that follows (it drives up to it; m), if that one moves (m/s). */
const FOLLOW_M = 1;
const MOVES_V = 0.5;
/** The way of one that is this long (s) from being past the entry is free by the time the next one gets there. */
const CLEARS_S = 1.2;
/** One that stands this far before the junction for somebody on foot is not about to come (m). */
const AFOOT_M = 4;
/** A gap to the one that goes into the lane before it opens up on the way there (m per m). */
const OPENS = 0.8;
/** ... and the car behind is not to brake harder than this (m/s²). */
const GENTLE_B = 2;
/** ... with this much room (m) and headway (s) to it at first. */
const LEAVE_M = 1.5;
const LEAVE_S = 0.9;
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

export class RightOfWay extends Grants {
  /** Approaches of each junction (by cluster). */
  private readonly entStart: Int32Array;
  private readonly entList: Int32Array;
  /** Per approach: the link straight on (-2 not looked for yet). */
  private readonly ahead1: Int32Array;
  readonly zip: Zip;
  readonly turns: FairTurn;
  /** It is the turn of the one `clear` was last asked for. */
  private due = false;
  readonly transit: TransitWay;
  /** The vehicle the last `free` or `clear` waits for (-1 unknown), and whether it has priority (else: is in the way). */
  holder = -1;
  lead = Infinity;
  constructor(
    V: Vehicles,
    private readonly L: Links,
    J: Junctions,
    private readonly sig: Signals,
    win: TrafficWindow,
    moves: Moves,
    private readonly back: StandBack,
    private readonly counters: { courtesy: number },
  ) {
    super(V, J, win, moves);
    const N = J.cluster.length;
    this.zip = new Zip(N);
    this.turns = new FairTurn(N, V, moves);
    this.transit = new TransitWay(V);
    this.ahead1 = new Int32Array(L.n).fill(-2);
    const start = new Int32Array(N + 1);
    for (let l = 0; l < L.n; l++) if (L.valid[l] && J.entry(l)) start[J.cluster[L.to[l]!]! + 1]!++;
    for (let n = 0; n < N; n++) start[n + 1]! += start[n]!;
    this.entStart = start.slice();
    this.entList = new Int32Array(start[N]!);
    for (let l = 0; l < L.n; l++)
      if (L.valid[l] && J.entry(l)) this.entList[start[J.cluster[L.to[l]!]!]!++] = l;
  }

  /** How far before the end of link l its cars (`big` 1: long vehicles) wait (m). */
  lineOf(l: number, big = 0): number {
    const c = this.J.cluster[this.L.to[l]!]!;
    return this.back.of(l, big, this.entList, this.entStart[c]!, this.entStart[c + 1]!);
  }

  /** Vehicle i drives from link l onto n: if that is within a junction and it has no grant for this way, it has one now. */
  entered(i: number, l: number, n: number, t: number): void {
    const { J, L, chain, moves } = this;
    if (!J.isJunction[L.to[l]!]) return;
    const c = J.cluster[L.to[l]!]!;
    if (L.round[n]! >= 0) this.zip.passed(c, L.round[l]! < 0);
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
      const line = -this.lineOf(mj.entry, long(V, j));
      if (
        at - V.len[j]! > mj.end ||
        // (it did not go: something else holds it)
        (at < line - AFOOT_M && V.v[j]! < 0.5 && V.why[j] === WHY_PERSON) ||
        (at < line && still > 0 && t > Math.max(this.goAt[j]!, this.since[k]!) + UNUSED_S)
      ) {
        this.drop(c, k);
        continue;
      }
      // (one driven out of a jam by a plan, or in a crash: its body is watched, not its way)
      if (!ok || V.man[j] || V.crash[j]) continue;
      if (this.pass(i, m, j, mj, at, at > line + 0.5 && still > HELD_S)) continue;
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
    // (into a roundabout: where there is room for this one behind it, it drives up to it. roomInRing)
    if (x.merge && entersRing(L, m.entry, m.chain[0]!) && rear + V.v[j]! * CLEARS_S > 0) return true;
    // it is past: or, going the same way from there, far enough ahead to be followed
    if (rear > (x.merge ? Math.min(x.b0 + FOLLOW_M, x.b1) : x.b1)) return true;
    // it stands: only where it stands is taken
    if (held) return at < x.b0 - 0.5;
    const vj = V.v[j]!;
    const vi = V.v[i]!;
    const margin = this.margin(i);
    // it is through before I come
    const till = x.merge ? Math.min(x.b0 + FOLLOW_M, x.b1) - rear : x.b1 - rear;
    if (vj > MOVES_V && till / vj + margin < timeFor(x.a0 - me, vi, SETOFF_A, L.speed[m.entry]!)) return true;
    // I am through before it comes
    return this.before(i, m, me, vi, x, at, vj, L.speed[mj.entry]!, margin);
  }

  /**
   * The vehicle from another approach that is to go before i, whose way is m, into the same lane, and has its way too
   * (-1: none): i follows it from here, or it would come to the lane's start at speed with the other one just there.
   * How far it is ahead (m) is in `lead`.
   */
  leader(c: number, i: number, m: Move): number {
    const { V, moves } = this;
    const o = c * SLOTS;
    let best = -1;
    this.lead = Infinity;
    if (this.count[c]! < 2) return best;
    const me = moves.along(V, i, m);
    for (let k = o + this.count[c]! - 1; k >= o; k--) {
      const j = this.veh[k]!;
      if (j === i || !V.alive[j] || V.man[j] || V.crash[j]) continue;
      const mj = moves.list[this.way[k]!]!;
      if (mj.entry === m.entry || mj.outLane !== m.outLane || mj.chain.at(-1) !== m.chain.at(-1)) continue;
      const x = moves.meet(m, mj, long(V, i), long(V, j));
      const at = moves.along(V, j, mj);
      if (!x || at === NEVER) continue;
      // who is there first by its speed goes first (a tie: who set off first)
      const d = x.a0 - me;
      const dj = x.b0 - at;
      const early = this.arrives(j, dj, mj.entry) - this.arrives(i, d, m.entry);
      if (early > 0.1 || (early > -0.1 && this.goAt[j]! >= this.goAt[i]!)) continue;
      // (there is still way to open up the gap; further off than i but faster, it is let by where the ways meet)
      const gap = Math.max(d - dj - V.len[j]! + OPENS * Math.max(d, 0), dj > 0 ? d : -Infinity);
      if (gap >= this.lead) continue;
      this.lead = gap;
      best = j;
    }
    return best;
  }

  /** Seconds until vehicle j, from approach e, has driven `d` metres. */
  private arrives(j: number, d: number, e: number): number {
    const v = this.V.v[j]!;
    return timeFor(d, v, IDM.a, Math.max(v, Math.min(this.L.speed[e]!, TURN_V)));
  }

  private margin(i: number): number {
    if (this.V.wait[i]! > WAITED_S || this.L.round[this.V.next[i]!]! >= 0)
      return MARGIN_WAITED_S * (1 + 0.6 * nature(this.V.slot[i]!));
    return MARGIN_S + MARGIN_VARY_S * nature(this.V.slot[i]!);
  }

  /**
   * Vehicle i, at `me` on its way, is through the stretch it shares (x; null: all of it, to `end`) before a car at `at`
   * on the other way, at speed vj, gets there; and where both go on in one lane, that car need not brake hard for it.
   */
  private before(
    i: number,
    m: Move,
    me: number,
    vi: number,
    x: Meet | null,
    at: number,
    vj: number,
    vmax: number,
    margin: number,
  ): boolean {
    const d = (x ? x.b0 : 0) - at;
    if (d <= 0) return false;
    const len = this.V.len[i]!;
    const merge = x !== null && x.merge;
    const to = (x ? (merge ? Math.min(x.a0 + BEHIND_M, x.a1) : x.a1) : m.end) + len - me;
    const top = Math.max(Math.min(this.L.speed[m.entry]!, TURN_V), vi);
    // (into a roundabout it only joins the lane: what counts is how near the next one is behind it then)
    const ring = merge && entersRing(this.L, m.entry, m.chain[0]!);
    const a = ring ? IDM.a : SETOFF_A;
    if (!ring && timeFor(d, vj, IDM.a, Math.max(vj, vmax)) < timeFor(to, vi, a, top) + margin) return false;
    if (!merge) return true;
    // as I come onto its lane: it is still my length, some room and a short headway away, and what it needs to slow down
    const on = Math.max(-me, 0);
    const mine = Math.min(Math.sqrt(vi * vi + 2 * a * on), top);
    const over = Math.max(vj - mine, 0);
    return -at - vj * timeFor(on, vi, a, top) > len + LEAVE_M + LEAVE_S * vj + (over * over) / (2 * GENTLE_B);
  }

  /** Whether the traffic that has priority over vehicle i, going way m from l through junction c, leaves it time to go. */
  clear(c: number, i: number, l: number, m: Move, turn: number, t: number): boolean {
    this.due = this.turns.has(c, i, t);
    for (let k = this.entStart[c]!; k < this.entStart[c + 1]!; k++) {
      const e = this.entList[k]!;
      if (e === l || (e ^ 1) === m.chain[m.chain.length - 1]) {
        if (e === l) continue;
      }
      const p = this.priority(l, turn, e);
      if (p === 0) continue;
      if (this.sig.on(this.L, e) && this.sig.state(e, t, 0) !== GREEN) continue;
      if (!this.gap(i, m, e, e, 0, p === 1, this.L.round[e]! >= 0 ? 5 : 2)) return false;
    }
    return true;
  }

  /** 0: approach e waits for l; 1: l waits for all from e; 2: l, turning left, waits for those from e that do not. */
  private priority(l: number, turn: number, e: number): number {
    const { L, J } = this;
    // (a roundabout: who is in it goes on, who comes gives way)
    if (L.round[l]! >= 0) return 0;
    if (L.round[e]! >= 0) return 1;
    if (L.cls[e]! > L.cls[l]!) return 0;
    if (J.facing(l, e)) return turn === TURN_LEFT || turn === TURN_BACK ? 2 : L.cls[e]! < L.cls[l]! ? 1 : 0;
    if (L.cls[e]! < L.cls[l]!) return 1;
    return J.fromRight(l, e) ? 1 : 0;
  }

  /** The cars on link q (`on` metres before the end of approach e, or on it) leave vehicle i the time it needs. */
  private gap(
    i: number,
    m: Move,
    e: number,
    q: number,
    on: number,
    all: boolean,
    deep: number,
    onto = q,
  ): boolean {
    const { V, L, J, moves } = this;
    const me = moves.along(V, i, m);
    const vi = V.v[i]!;
    const margin = this.margin(i);
    const li = long(V, i);
    const vmax = L.speed[e]!;
    // who comes and does not show yet where it goes is taken to go straight on, or on round
    const on1 = this.straightOn(e);
    const straight = on1 >= 0 ? this.wayOn(e, on1) : null;
    for (let lane = 0; lane < L.lanes[q]!; lane++) {
      const key = L.laneBase[q]! + lane;
      const lo = V.laneStart[key]!;
      const hi = V.laneStart[key + 1]!;
      for (let r = hi - 1; r >= lo && r >= hi - PER_LANE; r--) {
        const j = V.order[r]!;
        if (!V.alive[j] || V.man[j] || V.crash[j] || V.park[j]! >= 0) continue;
        if (V.why[j] === WHY_ZIP) {
          // it lets one in, and nobody behind it gets past
          if (L.lanes[q] === 1) return true;
          break;
        }
        const lj = V.link[j]!;
        // (it may have driven onto the next link in this very step)
        const over = lj === onto && onto !== q;
        if (lj !== q && !over) continue;
        if (q !== e && !over && V.next[j] !== onto) continue;
        const at = V.s[j]! - L.length[lj]! - (over ? on - L.length[onto]! : on);
        if (-at > BACK_M) break;
        const vj = V.v[j]!;
        // (not chosen yet where it goes, or on a link before the approach: it is taken to cross)
        const first = lj === e ? V.next[j]! : -1;
        const mj = first >= 0 ? this.known(j, e) : null;
        let b0: number;
        if (mj) {
          if (!all && J.turnsLeft(e, mj.chain[mj.chain.length - 1]!)) continue;
          const x = moves.meet(m, mj, li, long(V, j));
          if (!x) continue;
          b0 = x.b0;
          // (in a roundabout, held up only by those who came in before: the next ones do not slip in too)
          if (vj < 0.5 && lj === e && this.aboutToGo(j, first)) {
            this.holder = j;
            return false;
          }
          if (vj < 0.5 && ((V.why[j] === WHY_PERSON && at < -AFOOT_M) || this.due || !this.goes(i, j)))
            continue;
          if (this.before(i, m, me, vi, x, at, vj, vmax, margin)) break;
          // it is through before I come
          const out = (x.merge ? Math.min(b0 + BEHIND_M, x.b1) : x.b1) + V.len[j]! - at;
          if (vj > 1.5 && out / vj + margin < timeFor(x.a0 - me, vi, SETOFF_A, L.speed[m.entry]!)) continue;
        } else {
          if (vj < 0.5) continue;
          const x = straight ? moves.meet(m, straight, li, long(V, j)) : null;
          if (straight && !x) continue;
          b0 = x ? x.b0 : 0;
          if (this.before(i, m, me, vi, x, at, vj, vmax, margin)) break;
        }
        // slow traffic lets one in that has waited long
        // (in a jammed roundabout: one at a time, the zip rule; each at the line waits anew)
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
        for (let r = V.laneStart[key]!; r < top && !any; r++) {
          const j = V.order[r]!;
          any = V.next[j] === q || V.link[j] === q;
        }
        if (any && !this.gap(i, m, e, p, far, all, deep - 1, q)) return false;
      }
    }
    return true;
  }

  /** The link that goes straight on from approach e, or on round (-1: none does). */
  private straightOn(e: number): number {
    const { L, J } = this;
    const had = this.ahead1[e]!;
    if (had !== -2) return had;
    let to = onRound(L, e);
    for (let k = L.outStart[L.to[e]!]!; to < 0 && k < L.outStart[L.to[e]! + 1]!; k++)
      if (L.outList[k] !== (e ^ 1) && J.turn(e, L.outList[k]!) === TURN_STRAIGHT) to = L.outList[k]!;
    return (this.ahead1[e] = to >= 0 && !J.internal(to) ? to : -1);
  }

  private wayOn(e: number, to: number): Move {
    this.chain[0] = to;
    return this.moves.get(e, this.L.lanes[e]! - 1, this.chain, 1);
  }

  /** Vehicle j, standing in a roundabout before link n, goes on round as soon as those it let in have moved on. */
  private aboutToGo(j: number, n: number): boolean {
    const { V, L } = this;
    if (L.round[V.link[j]!]! < 0 || L.round[n]! < 0 || V.why[j] === WHY_PERSON) return false;
    return roomInRing(L, V, j, n, V.lane[j]!, true);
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
