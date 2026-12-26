// Ways out of a jam (jams.ts), and what each costs. A ring of vehicles waiting for each other opens when one of
// them moves out of the way of the one that waits for it. In the order drivers take them: one goes ahead where
// there is room to after all; one drives past what it waits for, or pulls aside, closer to the kerb or over the
// middle; one before the junction takes another street; one backs up, those behind it first; and last, slowly
// and where nothing is built or planted, past the other over the edge of the pavement and back to the street: nobody
// stops there to wait.
import { isTransit } from '../obstacles';
import { overlap } from '../obb';
import type { Bodies } from './bodies';
import { rightKerb } from './carriageway';
import { halfLen, halfWid, Plan, rollout, Route, STEP_M } from './drive-plan';
import { Crew, inWay, retreat, CLEAR_M, type RetreatCtx } from './retreat';
import type { SimWorld } from '../world';
import { WHY_LEADER } from './vehicles';

export const GO = 1;
export const ASIDE = 2;
export const BACK = 3;
export const OTHER = 4;

/** How far beside its lane a driver tries to get past (m, right positive), the nearest first. */
const OFFS = [0, 0.4, -0.4, 0.8, -0.8, 1.2, -1.2, 1.7, -1.7, 2.3, -2.3, 3.2, -3.2];
/** Its body may reach this far over the kerb, at the last (m), and within this of it it keeps off it. */
const PAVEMENT_M = 1.6;
const KERB_M = 0.1;
/** The way of the one let past is kept clear this far (m): a car, a tram. */
const WAY_M = 46;
const QUEUE_M = 9;
const TRACK_M = 34;
const TRACK_STEP_M = 1.5;
/** A tram's body bulges this much more on a curve, at most (m). */
const BULGE_M = 1.2;
/** What the ways cost, in metres of driving. */
const PAST_COST = 2;
const ASIDE_COST = 4;
const RAILS_COST = 30;
const BACK_COST = 8;
const OTHER_COST = 15;
const OFF_COST = 1.5;
const PAVEMENT_COST = 40;
/** Members of a long ring looked at. */
const LOOK = 14;
/** Bodies this near are taken into account (m). */
const NEAR_M = 62;

export interface JamCtx extends RetreatCtx {
  /** Vehicle i stands before a junction with another street to take. */
  other: (i: number) => boolean;
  /** Something no car may drive into stands at (x, z), heading h (walls, trees). */
  solid: (x: number, z: number, h: number) => boolean;
  /** Tram tracks run within r m of (x, z). */
  track: (x: number, z: number, r: number) => boolean;
  /** Vehicle i has begun its turn: another street of the junction, for less than `out` costs. */
  anew: (i: number, slot: number, cost: number, out: Way) => void;
  /** What vehicle i has tried in vain, or done before, costs (m). */
  extra: (i: number, how: number) => number;
}

export class Way {
  cost = Infinity;
  how = 0;
  /** The one that moves, and the slot of the one that then gets past (-1 none). */
  y = -1;
  slot = -1;
  off = 0;
  kerb = false;
  /** The street it takes instead of the one it has begun to turn into, and the one after it (-1: none). */
  anew = -1;
  next = -1;
  readonly plan = new Plan();
  readonly crew = new Crew();
}

export class JamPlanner {
  readonly B: Bodies;
  readonly R: Route;
  readonly p = new Plan();
  private readonly way = new Plan();
  private readonly crew = new Crew();
  private readonly pt = new Float64Array(5);

  constructor(private readonly c: JamCtx) {
    this.B = c.B;
    this.R = new Route(c.L, c.path);
  }

  get world(): SimWorld {
    return this.c.w;
  }

  /** The cheapest way out of the ring of agent slots `ring` (each waits for the next) into `out`. */
  solve(ring: Int32Array, n: number, out: Way): boolean {
    const { c, B } = this;
    const { w, V } = c;
    out.cost = Infinity;
    out.how = 0;
    out.anew = -1;
    for (let q = 0, looked = 0; q < n && looked < LOOK; q++) {
      const a = ring[q]!;
      const b = ring[(q + 1) % n]!;
      const x = c.bySlot[a]!;
      const y = c.bySlot[b]!;
      // (right behind the next one in its lane: neither can do anything about the other)
      if (n > 2 && x >= 0 && y >= 0 && V.why[x] === WHY_LEADER) continue;
      looked++;
      const o = b * 4;
      B.gather(w, w.agents.pos[o]!, w.agents.pos[o + 2]!, NEAR_M, w.agents.level[b]!);
      if (x >= 0 && c.able(x)) {
        this.past(x, b, out);
        if (OTHER_COST + c.extra(x, OTHER) < out.cost && c.other(x)) {
          out.cost = OTHER_COST + c.extra(x, OTHER);
          out.how = OTHER;
          out.y = x;
          out.slot = -1;
          out.anew = -1;
        }
        c.anew(x, b, OTHER_COST + c.extra(x, GO), out);
      }
      if (y >= 0 && c.able(y)) this.yields(a, y, out);
    }
    return out.cost < Infinity;
  }

  /** Bounds of the offsets of vehicle i that keep its body on the street. */
  private range(i: number): [number, number] {
    const { L, V, path } = this.c;
    const l = V.link[i]!;
    const own = path.laneLat(l, V.lane[i]!, V.s[i]!);
    const hi = rightKerb(L, l);
    const lo = L.valid[l ^ 1] ? -rightKerb(L, l ^ 1) : -hi;
    const hw = halfWid(V, i) + KERB_M;
    return [Math.min(0, lo + hw - own), Math.max(0, hi - hw - own)];
  }

  /** On the pavement: nothing built or planted on the plan's line. */
  private open(p: Plan): boolean {
    for (let e = 0; e < p.n; e += 2) if (this.c.solid(p.x[e]!, p.z[e]!, p.h[e]!)) return false;
    return true;
  }

  /** Vehicle x drives past the body of agent slot b, which it waits for. */
  private past(x: number, b: number, out: Way): void {
    const { c, B, R, p } = this;
    const { w, V } = c;
    const P = w.agents.pos;
    const s = V.slot[x]! * 4;
    B.all();
    B.leave(w, V.slot[x]!, 1);
    const [lo, hi] = this.range(x);
    // as far as the other's far end
    const h = P[s + 3]!;
    const dh = P[b * 4 + 3]! - h;
    const along = (P[b * 4]! - P[s]!) * Math.cos(h) + (P[b * 4 + 2]! - P[s + 2]!) * Math.sin(h);
    const O = w.obstacles;
    const until = Math.max(
      3,
      along + Math.abs(Math.cos(dh)) * O.half[b]! + Math.abs(Math.sin(dh)) * O.halfW[b]! + 1.5,
    );
    for (const off of OFFS) {
      const kerb = off < lo - 0.01 || off > hi + 0.01;
      if (kerb && (off < lo - PAVEMENT_M || off > hi + PAVEMENT_M)) continue;
      const cost =
        (off === 0 ? 0 : PAST_COST + Math.abs(off) * OFF_COST) + (kerb ? PAVEMENT_COST : 0) + c.extra(x, GO);
      if (cost >= out.cost) continue;
      rollout(w, V, c.L, B, R, x, off, until, until + 10, p);
      if (p.length < Math.min(3, until) || !this.clearAhead(x, b) || (kerb && !this.open(p))) continue;
      // back in its lane by the end of it, not left standing on the oncoming side
      const e = p.n - 1;
      const beside = p.lat[e]! - c.path.laneLat(p.link[e]!, p.lane[e]!, p.s[e]!);
      if (Math.abs(beside) > 0.9 && p.met !== -1) continue;
      // (over the pavement only with all of the way back to the street free)
      if (kerb && Math.abs(beside) > 0.4) continue;
      out.cost = cost;
      out.how = GO;
      out.y = x;
      out.slot = b;
      out.off = off;
      out.kerb = kerb;
      out.anew = -1;
      out.plan.copy(p);
    }
  }

  /** At the end of the plan p nothing of agent b (or any tram) stands right before vehicle x any more. */
  private clearAhead(x: number, b: number): boolean {
    const { c, B, p } = this;
    const A = c.w.agents;
    const e = p.n - 1;
    if (p.met >= 0 && B.slot[p.met] === b) return false;
    const hl = halfLen(c.V, x);
    const cx = p.x[e]! + Math.cos(p.h[e]!) * (hl + 1.5);
    const cz = p.z[e]! + Math.sin(p.h[e]!) * (hl + 1.5);
    const tram = isTransit(A.kind[b]!);
    for (let q = 0; q < B.n; q++) {
      const s = B.slot[q]!;
      if (s !== b && !(tram && isTransit(A.kind[s]!))) continue;
      const o = q * 5;
      const f = B.b;
      if (overlap(cx, cz, p.h[e]!, 1.5, halfWid(c.V, x), f[o]!, f[o + 1]!, f[o + 2]!, f[o + 3]!, f[o + 4]!))
        return false;
    }
    return true;
  }

  /** The way agent `a` takes once `y` has gone, into `out`: its half length and width there, or null. */
  wayOf(a: number, y: number, out: Plan): [number, number] | null {
    const { c, B } = this;
    const { w, V } = c;
    const x = c.bySlot[a]!;
    if (x < 0) return this.track(a, TRACK_M, out);
    B.all();
    B.leave(w, a, 1);
    B.leave(w, V.slot[y]!, 1);
    this.behind(y, x);
    rollout(w, V, c.L, B, this.R, x, 0, 0, WAY_M, out);
    // (others stand further on in a queue: at least its first metres are to be clear)
    for (let k = 0; k < 4 && out.length < QUEUE_M && out.met >= 0 && !B.parked[out.met]; k++) {
      B.leave(w, B.slot[out.met]!, 1);
      rollout(w, V, c.L, B, this.R, x, 0, 0, QUEUE_M, out);
    }
    return out.length >= 3 ? [halfLen(V, x), halfWid(V, x)] : null;
  }

  /** The next `m` metres of track of the tram or bus in slot `a`. */
  track(a: number, m: number, out: Plan): [number, number] | null {
    const { w } = this.c;
    const pt = this.pt;
    if (!w.trackAhead) return null;
    out.n = 0;
    out.trailer = false;
    const len = 2 * w.obstacles.half[a]!;
    let bulge = 0;
    for (let d = -1; d <= m; d += TRACK_STEP_M) {
      if (!w.trackAhead(a, d, pt)) break;
      const e = out.n++;
      out.x[e] = pt[0]!;
      out.z[e] = pt[2]!;
      out.h[e] = pt[3]!;
      out.d[e] = d + 1;
      if (e) {
        const dh = Math.abs(Math.atan2(Math.sin(pt[3]! - out.h[e - 1]!), Math.cos(pt[3]! - out.h[e - 1]!)));
        bulge = Math.max(bulge, Math.min(BULGE_M, (len * len * dh) / (8 * TRACK_STEP_M)));
      }
    }
    return out.n > 1 ? [TRACK_STEP_M, w.obstacles.halfW[a]! + bulge] : null;
  }

  /** Leaves out those that wait in line behind vehicle y (they would back up with it), not x. */
  private behind(y: number, x: number): void {
    const { w, V, bySlot } = this.c;
    const P = w.agents.pos;
    const at = [y];
    for (let k = 0; k < at.length && at.length < 9; k++) {
      const s = V.slot[at[k]!]!;
      for (let q = 0; q < this.B.n; q++) {
        const j = this.B.skip[q] ? -1 : bySlot[this.B.slot[q]!]!;
        if (j < 0 || j === x || V.whySlot[j] !== s) continue;
        if (Math.cos(P[V.slot[j]! * 4 + 3]! - P[s * 4 + 3]!) < 0.5) continue;
        this.B.leave(w, V.slot[j]!, 1);
        at.push(j);
      }
    }
  }

  /** Vehicle y makes way for agent `a`, which waits for it: it pulls aside, or backs up. */
  private yields(a: number, y: number, out: Way): void {
    const { c, B, R, p, way } = this;
    const { w, V } = c;
    if (ASIDE_COST + c.extra(y, ASIDE) >= out.cost && BACK_COST + c.extra(y, BACK) >= out.cost) return;
    const size = this.wayOf(a, y, way);
    if (!size) return;
    const [hl, hw] = [halfLen(V, y), halfWid(V, y)];
    // (it stands beside that way: its going would help nobody)
    if (!this.blocks(y, size)) return;
    B.all();
    B.leave(w, V.slot[y]!, 1);
    const [lo, hi] = this.range(y);
    for (const off of OFFS) {
      // (it stops there and waits: never on the pavement; past somebody it may use it, and is back at the end)
      if (off < lo - 0.01 || off > hi + 0.01) continue;
      const base = ASIDE_COST + Math.abs(off) * OFF_COST + c.extra(y, ASIDE);
      if (base >= out.cost) continue;
      rollout(w, V, c.L, B, R, y, off, Infinity, 16, p);
      let e = 2;
      while (
        e < p.n &&
        (inWay(way, size[0], size[1], p.x[e]!, p.z[e]!, p.h[e]!, hl, hw, CLEAR_M) || this.tail(e, size))
      )
        e++;
      if (e >= p.n || base + e * STEP_M * 0.4 >= out.cost) continue;
      const cost = base + e * STEP_M * 0.4 + this.rails(p, e);
      if (cost >= out.cost) continue;
      p.n = e + 1;
      out.cost = cost;
      out.how = ASIDE;
      out.y = y;
      out.slot = a;
      out.off = off;
      out.kerb = false;
      out.anew = -1;
      out.plan.copy(p);
    }
    if (BACK_COST + c.extra(y, BACK) >= out.cost) return;
    B.all();
    if (!retreat(c, y, way, size[0], size[1], c.bySlot[a]!, this.crew)) return;
    const q = this.crew.plan[0]!;
    const e = q.n - 1;
    const cost =
      BACK_COST +
      0.35 * this.crew.metres +
      3 * (this.crew.n - 1) +
      (hl > 3.5 ? 4 : 0) +
      (q.trailer ? 10 : 0) +
      this.rails(q, e) +
      c.extra(y, BACK);
    if (cost >= out.cost) return;
    out.cost = cost;
    out.how = BACK;
    out.y = y;
    out.slot = a;
    out.kerb = false;
    out.anew = -1;
    out.crew.n = this.crew.n;
    for (let k = 0; k < this.crew.n; k++) {
      out.crew.i[k] = this.crew.i[k]!;
      out.crew.plan[k]!.copy(this.crew.plan[k]!);
    }
  }

  /** What it costs to stand at point e of plan p: on tram rails only if there is hardly another way (or it does already). */
  private rails(p: Plan, e: number): number {
    const c = this.c;
    return c.track(p.x[e]!, p.z[e]!, 1.6) && !c.track(p.x[0]!, p.z[0]!, 1.6) ? RAILS_COST : 0;
  }

  /** Vehicle y (or its trailer) stands in the way `way`, where it is now. */
  private blocks(y: number, size: [number, number]): boolean {
    const { w, V } = this.c;
    const P = w.agents.pos;
    const s = V.slot[y]!;
    const o = s * 4;
    const [hl, hw] = [halfLen(V, y), halfWid(V, y)];
    if (inWay(this.way, size[0], size[1], P[o]!, P[o + 2]!, P[o + 3]!, hl, hw, CLEAR_M)) return true;
    const t = w.agents.tow[s]! * 4;
    return t >= 0 && inWay(this.way, size[0], size[1], P[t]!, P[t + 2]!, P[t + 3]!, 6.8, 1.28, CLEAR_M);
  }

  /** The trailer behind it is in the way still, at point e of the plan. */
  private tail(e: number, size: [number, number]): boolean {
    const p = this.p;
    return p.trailer && inWay(this.way, size[0], size[1], p.tx[e]!, p.tz[e]!, p.th[e]!, 6.8, 1.28, CLEAR_M);
  }
}
