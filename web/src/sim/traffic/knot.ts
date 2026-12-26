// A whole blocked group untangled together (M9 round 1, traffic step 8). Where no single move opens a ring
// (jam-plan.ts), a driver has to back up a little so that the next one can, and only then a third gets out. Each vehicle
// of the group has lines it can drive: back along where it came from, forwards along its way, a little to either side. On
// them a few steps in turn, one vehicle at a time, are searched, the cheapest first, until one of the ring is out and
// away. Nobody's body comes into another's anywhere on the way. The search is spread over ticks.
import { isTransit } from '../obstacles';
import { overlap } from '../obb';
import type { SimWorld } from '../world';
import { rightKerb } from './carriageway';
import { halfLen, halfWid, Plan, POINTS, rollout, type Route } from './drive-plan';
import type { JamCtx } from './jam-plan';
import { wayBack } from './retreat';
import { TRAILER_HALF, TRAILER_HALF_W } from './retreat';

/** Vehicles that move for one knot at most; the places each may stand in. */
export const MEMBERS = 7;
const NODES = 128;
const BACK_NODES = 30;
/** Lines from where it stands, and as many again from where it has backed to. */
const LINES = 6;
const HERE = 3;
const LINE_NODES = 28;
/** Bodies this near are taken into account (m); one that stands in a line's first metres comes into the group. */
const NEAR_M = 62;
const HELP_M = [13, 6, 13, 4];
/** The second lines begin so many places back (half metres), by the number of tries before. */
const AFTER = [5, 8, 3, 11, 6];
/** What a metre costs, forwards and backwards, and each change of who drives. */
const FORTH = 1;
const BACK = 2;
const TURN = 5;
/** To stand on tram rails costs this much (one that does already: nothing). */
const RAIL = 30;
/** Out and away: driven this far at least, or this far in any case (m). */
const OUT_M = 5;
const FAR_M = 24;
/** States looked at for one knot, and in one tick. */
const MOST = 40000;
/** They stop after so many places only (about metres), or as far as they can. */
const STOPS = [0, 1, 1, 1, 0, 1, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const A_TICK = 260;
/** The room kept between two bodies (m), and how far beside its lane one drives, by the number of tries before. */
const ROOM = [0.2, 0.2, 0.1, 0.05];
const OFFS = [
  [0, 0.8, -0.8],
  [0, 1.5, -1.5],
  [0, 0.5, -0.5],
  [0.3, 1.1, -1.1],
];
/** Two that touch already may stay as near (m), tried in turn. */
const NEARER = [0, -0.1, -0.2, -0.35, -0.5, -0.8, -1.2];

/** One of the group: the lines it can drive and the places on them (0: where it stands). */
class Member {
  slot = -1;
  /** Its vehicle index, or -1: a tram, which only goes on along its track. */
  i = -1;
  id = 0;
  ring = false;
  hl = 0;
  hw = 0;
  readonly back = new Plan();
  readonly lines = Array.from({ length: LINES }, () => new Plan());
  /** Places along its way back, and along each line; the first place of each line. */
  nBack = 0;
  readonly nLine = new Int32Array(LINES);
  /** The place back where its second lines begin (0: it has none). */
  after = 0;
  /** Per place: pose, its trailer's, and whether it is out there. */
  readonly pose = new Float64Array(NODES * 6);
  readonly out = new Uint8Array(NODES);
  /** ... and whether that is on tram rails. */
  readonly rail = new Uint8Array(NODES);
  trailer = false;
  n = 0;
}

/** One vehicle of the group drives this. */
export interface Move {
  k: number;
  plan: Plan;
}

export class Knot {
  n = 0;
  readonly m = Array.from({ length: MEMBERS }, () => new Member());
  /** What was found: moves in turn. */
  readonly moves: Move[] = [];
  room = 0;
  /** States looked at (stats). */
  looked = 0;
  /** Per pair of members: 1 their bodies meet there, 0 not, 2 not looked at; and the room kept. */
  private readonly meet = new Uint8Array(MEMBERS * MEMBERS * NODES * NODES);
  private readonly keep = new Float64Array(MEMBERS * MEMBERS);
  /** States: places (packed), cost, the state before, and which member moved there. */
  private readonly at = new Float64Array(MOST);
  private readonly cost = new Float64Array(MOST);
  private readonly from = new Int32Array(MOST);
  private readonly who = new Int8Array(MOST);
  private count = 0;
  private readonly seen = new Map<number, number>();
  private readonly queue: number[][] = [];
  private level = 0;
  /** Members that move in this search (a bit each), and those that were in the way of one. */
  private active = 0;
  private blamed = 0;
  private readonly pos = new Int32Array(MEMBERS);

  constructor(
    private readonly c: JamCtx,
    private readonly R: Route,
    private readonly track: (slot: number, m: number, out: Plan) => [number, number] | null,
  ) {}

  /** Takes the ring (agent slots) and who stands about it; false when there is nothing to try. */
  set(ring: Int32Array, n: number, tries: number): boolean {
    const { c } = this;
    const { w } = c;
    const A = w.agents;
    const P = A.pos;
    this.n = 0;
    // (of a long ring some that stand together, others with each try)
    const first = n > MEMBERS ? (tries * 3) % n : 0;
    for (let q = 0; q < n && this.n < MEMBERS; q++) this.take(w, ring[(first + q) % n]!, true);
    if (!this.n) return false;
    const t = Math.min(tries, ROOM.length - 1);
    this.room = ROOM[t]!;
    const o = this.m[0]!.slot * 4;
    const B = c.B;
    B.gather(w, P[o]!, P[o + 2]!, NEAR_M, A.level[this.m[0]!.slot]!);
    B.all();
    for (let q = 0; q < this.n; q++) B.leave(w, this.m[q]!.slot, 1);
    let out = false;
    this.help = HELP_M[tries % HELP_M.length]!;
    for (let q = 0; q < this.n; q++)
      out = this.ways(w, this.m[q]!, OFFS[tries % OFFS.length]!, AFTER[tries % AFTER.length]!) || out;
    if (!out) return false;
    for (let a = 0; a < this.n; a++)
      for (let b = 0; b < a; b++) this.keep[a * MEMBERS + b] = this.near(this.m[a]!, this.m[b]!);
    this.meet.fill(2, 0, this.n * MEMBERS * NODES * NODES);
    this.looked = this.active = 0;
    for (let q = 0; q < this.n; q++) if (this.m[q]!.ring) this.active |= 1 << q;
    this.moves.length = 0;
    this.start();
    return true;
  }

  private help = 0;

  private start(): void {
    this.seen.clear();
    this.queue.length = 0;
    this.level = this.count = this.blamed = 0;
    this.push(0, 0, -1, -1);
  }

  /** Those of the ring cannot do it alone: who was in their way moves too. */
  private widen(): boolean {
    if (!(this.blamed & ~this.active)) return false;
    this.active |= this.blamed;
    this.start();
    return true;
  }

  private take(w: SimWorld, slot: number, ring: boolean): void {
    const V = this.c.V;
    for (let q = 0; q < this.n; q++) if (this.m[q]!.slot === slot) return;
    const i = this.c.bySlot[slot]!;
    if (i >= 0 ? !this.c.able(i) : !isTransit(w.agents.kind[slot]!)) return;
    const m = this.m[this.n++]!;
    m.slot = slot;
    m.i = i;
    m.id = w.agents.id[slot]!;
    m.ring = ring;
    m.hl = i >= 0 ? halfLen(V, i) : w.obstacles.half[slot]!;
    m.hw = i >= 0 ? halfWid(V, i) : w.obstacles.halfW[slot]!;
  }

  /** Body b stands in a member's line: it is asked to move too, if it can. */
  private join(w: SimWorld, b: number): boolean {
    const { B, bySlot, V } = this.c;
    const i = B.parked[b] ? -1 : bySlot[B.slot[b]!]!;
    if (i < 0 || this.n >= MEMBERS || V.stopT[i]! < 2 || !this.c.able(i)) return false;
    this.take(w, V.slot[i]!, false);
    B.leave(w, V.slot[i]!, 1);
    return true;
  }

  /** The places member m can stand in, nothing but the group's own bodies left out; whether one is out. */
  private ways(w: SimWorld, m: Member, offs: number[], after: number): boolean {
    const { c } = this;
    const { V, L, B } = c;
    const P = w.agents.pos;
    const o = m.slot * 4;
    m.n = 0;
    m.nBack = m.after = 0;
    m.nLine.fill(0);
    m.trailer = false;
    let out = false;
    if (m.i < 0) {
      this.place(m, P[o]!, P[o + 2]!, P[o + 3]!, false);
      const line = m.lines[0]!;
      if (!this.track(m.slot, FAR_M, line)) return false;
      for (let e = 1; e < line.n && m.nLine[0]! < LINE_NODES; e++) {
        if (line.d[e]! < 1) continue;
        const hit = B.clash(line.x[e]!, line.z[e]!, line.h[e]!, m.hl, m.hw, 0.1, P[o]!, P[o + 2]!, P[o + 3]!);
        if (hit >= 0 && !isTransit(w.agents.kind[B.slot[hit]!]!)) break;
        this.place(m, line.x[e]!, line.z[e]!, line.h[e]!, line.d[e]! > 2 * m.hl);
        out ||= line.d[e]! > 2 * m.hl;
        m.nLine[0]!++;
      }
      return out;
    }
    const i = m.i;
    const back = m.back;
    wayBack(w, c.net, V, L, c.path, c.trail, i, back);
    m.trailer = back.trailer;
    this.point(m, back, 0, false);
    for (let e = 1; e < back.n && m.nBack < BACK_NODES; e++) {
      const [x, z, h] = [back.x[e]!, back.z[e]!, back.h[e]!];
      let hit = B.clash(x, z, h, m.hl, m.hw, this.room, back.x[0]!, back.z[0]!, back.h[0]!);
      if (hit < 0 && back.trailer)
        hit = B.clash(back.tx[e]!, back.tz[e]!, back.th[e]!, TRAILER_HALF, TRAILER_HALF_W, this.room, back.tx[0]!, back.tz[0]!, back.th[0]!); // prettier-ignore
      if (hit >= 0) {
        if (back.d[e]! > this.help || !this.join(w, hit)) break;
        e--;
        continue;
      }
      this.point(m, back, e, false);
      m.nBack++;
    }
    // (in the street, not over the kerb)
    const l = V.link[i]!;
    const own = c.path.laneLat(l, V.lane[i]!, V.s[i]!);
    const hi = rightKerb(L, l) - m.hw - 0.1 - own;
    const lo = (L.valid[l ^ 1] ? -rightKerb(L, l ^ 1) : -rightKerb(L, l)) + m.hw + 0.1 - own;
    const inside = V.s[i]! - V.len[i]! < 0.5;
    // (one that only stands about before the junction does not drive in to help)
    if (!m.ring && !inside) return false;
    for (let q = 0; q < HERE; q++) {
      const off = Math.max(Math.min(0, lo), Math.min(Math.max(0, hi), offs[q]!));
      if (q && Math.abs(off) < 0.25) continue;
      out = this.line(w, m, q, off, inside) || out;
    }
    // (back a little, and round once more: a tight turn in two goes)
    m.after = m.ring && inside && !m.trailer && m.nBack > 1 ? Math.min(after, m.nBack) : 0;
    if (m.after) {
      this.asIf(w, i, back, m.after);
      for (let q = HERE; q < LINES; q++) out = this.line(w, m, q, offs[q - HERE]! * 0.6, inside) || out;
      this.asWas(w, i);
    }
    return out && m.ring;
  }

  /** Line q of member m, `off` beside its lane; whether it leads out. */
  private line(w: SimWorld, m: Member, q: number, off: number, inside: boolean): boolean {
    const { V, L, B } = this.c;
    const i = m.i;
    const l = V.link[i]!;
    const line = m.lines[q]!;
    do rollout(w, V, L, B, this.R, i, off, 9, FAR_M + 4, line);
    while (line.met >= 0 && line.length < this.help && this.join(w, line.met));
    for (let e = 2; e < line.n && m.nLine[q]! < LINE_NODES && m.n < NODES; e += 2) {
      const free = line.s[e]! - V.len[i]! >= 0.5 && (inside || line.link[e] !== l) && line.d[e]! >= OUT_M;
      const gone = free || line.d[e]! >= FAR_M;
      this.point(m, line, e, gone);
      m.nLine[q]!++;
      if (gone) return true;
    }
    return false;
  }

  private readonly was = new Float64Array(11);
  /** Vehicle i as if it had backed to point e of the plan. */
  private asIf(w: SimWorld, i: number, p: Plan, e: number): void {
    const { V } = this.c;
    const { was } = this;
    const P = w.agents.pos;
    const o = V.slot[i]! * 4;
    was.set([P[o]!, P[o + 2]!, P[o + 3]!, V.link[i]!, V.next[i]!, V.next2[i]!, V.next3[i]!, V.lane[i]!]);
    was.set([V.s[i]!, V.prev[i]!, V.latIn[i]!], 8);
    P[o] = p.x[e]!;
    P[o + 2] = p.z[e]!;
    P[o + 3] = p.h[e]!;
    if (p.link[e] !== V.link[i]) {
      V.next3[i] = V.next2[i]!;
      V.next2[i] = V.next[i]!;
      V.next[i] = V.link[i]!;
      V.link[i] = p.link[e]!;
    }
    V.lane[i] = p.lane[e]!;
    V.s[i] = p.s[e]!;
    V.prev[i] = p.prev[e]!;
    V.latIn[i] = p.latIn[e]!;
  }

  private asWas(w: SimWorld, i: number): void {
    const { V } = this.c;
    const { was } = this;
    const P = w.agents.pos;
    const o = V.slot[i]! * 4;
    [P[o], P[o + 2], P[o + 3]] = [was[0]!, was[1]!, was[2]!];
    [V.link[i], V.next[i], V.next2[i], V.next3[i]] = [was[3]!, was[4]!, was[5]!, was[6]!];
    [V.lane[i], V.s[i], V.prev[i], V.latIn[i]] = [was[7]!, was[8]!, was[9]!, was[10]!];
  }

  private place(m: Member, x: number, z: number, h: number, out: boolean): void {
    const o = m.n * 6;
    m.pose[o] = x;
    m.pose[o + 1] = z;
    m.pose[o + 2] = h;
    m.rail[m.n] = m.i >= 0 && !out && this.c.track(x, z, 1.6) ? 1 : 0;
    m.out[m.n++] = out && m.ring ? 1 : 0;
  }

  private point(m: Member, p: Plan, e: number, out: boolean): void {
    const o = m.n * 6;
    this.place(m, p.x[e]!, p.z[e]!, p.h[e]!, out);
    if (!m.trailer) return;
    m.pose[o + 3] = p.tx[e]!;
    m.pose[o + 4] = p.tz[e]!;
    m.pose[o + 5] = p.th[e]!;
  }

  /** The room two members keep: less where they stand nearer than that already. */
  private near(a: Member, b: Member): number {
    if (!this.touch(a, 0, b, 0, this.room)) return this.room;
    for (const d of NEARER) if (d < this.room && !this.touch(a, 0, b, 0, d)) return d - 0.02;
    return -2;
  }

  private touch(a: Member, p: number, b: Member, q: number, room: number): boolean {
    const [f, g] = [a.pose, b.pose];
    const [o, u] = [p * 6, q * 6];
    if (
      overlap(f[o]!, f[o + 1]!, f[o + 2]!, a.hl + room, a.hw + room, g[u]!, g[u + 1]!, g[u + 2]!, b.hl, b.hw)
    )
      return true;
    const [tl, tw] = [TRAILER_HALF, TRAILER_HALF_W];
    if (
      a.trailer &&
      overlap(f[o + 3]!, f[o + 4]!, f[o + 5]!, tl + room, tw + room, g[u]!, g[u + 1]!, g[u + 2]!, b.hl, b.hw)
    )
      // prettier-ignore
      return true;
    if (!b.trailer) return false;
    return (
      overlap(f[o]!, f[o + 1]!, f[o + 2]!, a.hl + room, a.hw + room, g[u + 3]!, g[u + 4]!, g[u + 5]!, tl, tw) || // prettier-ignore
      (a.trailer &&
        overlap(f[o + 3]!, f[o + 4]!, f[o + 5]!, tl + room, tw + room, g[u + 3]!, g[u + 4]!, g[u + 5]!, tl, tw)) // prettier-ignore
    );
  }

  /** Member k may stand in its place p, the others where `pos` says. */
  private free(k: number, p: number): boolean {
    for (let b = 0; b < this.n; b++) {
      if (b === k) continue;
      const [hi, lo, ph, pl] = k > b ? [k, b, p, this.pos[b]!] : [b, k, this.pos[b]!, p];
      const o = ((hi * MEMBERS + lo) * NODES + ph) * NODES + pl;
      let m = this.meet[o]!;
      if (m === 2)
        this.meet[o] = m = this.touch(this.m[hi]!, ph, this.m[lo]!, pl, this.keep[hi * MEMBERS + lo]!)
          ? 1
          : 0;
      if (m) {
        this.blamed |= 1 << b;
        return false;
      }
    }
    return true;
  }

  private push(at: number, cost: number, from: number, who: number): number {
    if (who >= 0) {
      const m = this.m[who]!;
      if (m.rail[Math.floor(at / NODES ** who) % NODES] && !m.rail[0]) cost += RAIL;
    }
    const was = this.seen.get(at);
    if (was !== undefined && was <= cost) return -1;
    if (this.count >= MOST) return -1;
    this.seen.set(at, cost);
    const s = this.count++;
    this.at[s] = at;
    this.cost[s] = cost;
    this.from[s] = from;
    this.who[s] = who;
    (this.queue[Math.round(cost)] ??= []).push(s);
    return s;
  }

  /** Looks on for a tick: 1 found (`moves`), -1 there is none, 0 not done yet. */
  search(): number {
    for (let q = 0; q < A_TICK; q++) {
      while (this.level < this.queue.length && !this.queue[this.level]?.length) this.level++;
      const s = this.queue[this.level]?.pop();
      if (s === undefined) {
        if (this.widen()) continue;
        return -1;
      }
      if (this.seen.get(this.at[s]!)! < this.cost[s]!) continue;
      this.looked++;
      let at = this.at[s]!;
      for (let k = 0; k < this.n; k++) {
        this.pos[k] = at % NODES;
        at = Math.floor(at / NODES);
      }
      for (let k = 0; k < this.n; k++)
        if (this.active & (1 << k) && this.who[s] !== k && this.slide(s, k)) return 1;
      if (this.count >= MOST && !this.widen()) return -1;
    }
    return 0;
  }

  /** From state s member k drives: as far as it can, each place on the way a new state. True: it is out. */
  private slide(s: number, k: number): boolean {
    const m = this.m[k]!;
    const p = this.pos[k]!;
    const unit = NODES ** k;
    const base = this.at[s]! - p * unit;
    const cost = this.cost[s]! + TURN;
    let first = true;
    if (p <= m.nBack) {
      // back, from where it stands or has backed to
      let q = p + 1;
      for (; q <= m.nBack && this.free(k, q); q++)
        if (STOPS[q - p] || q === m.after) this.push(base + q * unit, cost + (q - p) * BACK, s, k);
      if (--q > p && !STOPS[q - p]) this.push(base + q * unit, cost + (q - p) * BACK, s, k);
      // forwards again, and then on along each line
      for (q = p - 1; q >= 0 && this.free(k, q); q--)
        if (!q || STOPS[p - q]) this.push(base + q * unit, cost + (p - q) * FORTH, s, k);
      first = q < 0;
      if (!first && p !== m.after) return false;
    }
    let f = m.nBack + 1;
    for (let line = 0; line < LINES; line++) {
      const end = f + m.nLine[line]!;
      const on = p >= f && p < end;
      const second = line >= HERE;
      if (on || (second ? m.after > 0 && p === m.after : first && p <= m.nBack))
        for (let q = on ? p + 1 : f; q < end && this.free(k, q); q++) {
          const go = cost + (q - (on ? p : f - 1) + (on || second ? 0 : p)) * FORTH + (line % HERE ? 2 : 0);
          const t = m.out[q] || STOPS[q - (on ? p : f - 1)] ? this.push(base + q * unit, go, s, k) : -1;
          if (m.out[q]) {
            if (t >= 0) this.trace(t);
            else this.trace(s, k, q);
            return true;
          }
        }
      f = end;
    }
    return false;
  }

  /** The moves that lead to state t (and one more). */
  private trace(t: number, k = -1, q = 0): void {
    this.moves.length = 0;
    if (k >= 0) this.moves.push(this.move(k, Math.floor(this.at[t]! / NODES ** k) % NODES, q));
    for (let s = t; this.from[s]! >= 0; s = this.from[s]!) {
      const who = this.who[s]!;
      const unit = NODES ** who;
      const p = Math.floor(this.at[this.from[s]!]! / unit) % NODES;
      this.moves.unshift(this.move(who, p, Math.floor(this.at[s]! / unit) % NODES));
    }
  }

  /** Member k's drive from its place p to q. */
  private move(k: number, p: number, q: number): Move {
    const m = this.m[k]!;
    const plan = new Plan();
    plan.trailer = m.trailer;
    plan.back = q <= m.nBack && q > p;
    if (p <= m.nBack && q <= m.nBack) {
      for (let e = p; ; e += q > p ? 1 : -1) {
        plan.add(m.back, e);
        if (e === q) break;
      }
      return { k, plan };
    }
    let f = m.nBack + 1;
    let line = 0;
    while (q >= f + m.nLine[line]!) f += m.nLine[line++]!;
    const src = m.lines[line]!;
    if (m.i < 0) {
      // (a tram's own way: only how far it is)
      for (let e = 0; e < src.n && e <= q; e++) plan.add(src, e);
      return { k, plan };
    }
    if (p <= m.nBack && line < HERE) for (let e = p; e > 0; e--) plan.add(m.back, e);
    for (let e = p > m.nBack ? (p - f + 1) * 2 : 0; e <= (q - f + 1) * 2 && plan.n < POINTS; e++)
      plan.add(src, e);
    return { k, plan };
  }
}
