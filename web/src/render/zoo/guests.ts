// The visitors of the zoo: families and friends who come in at an entrance, walk the real paths, stop where one can
// look into an enclosure, eat, and go home. No three.js here: tests/unit/zoo.test.ts runs it bare.
import { Rng } from '../../core/rng';
import { inRing, type ZooFile } from './data';

const GROUPS = 340;
const WALK = 1.05;
const FADE_S = 1.2;
/** On steps a pram has to be carried: they go round. */
const STEP_COST = 14;
const SIDE_M = 0.42;

export type GuestDoing = 'walks' | 'looks' | 'photo' | 'inside' | 'waits';

export interface Guest {
  id: number;
  x: number;
  z: number;
  heading: number;
  /** Height as a share of a grown-up's. */
  size: number;
  child: boolean;
  pram: boolean;
  shown: number;
  doing: GuestDoing;
  walking: boolean;
  /** Its own way: points, and metres along it. */
  line: number[];
  at: number;
  s: number;
  side: number;
  face: number;
  /** The place of the net it stands at: way, metres along it. */
  way: number;
  along: number;
}
interface Group {
  n: number;
  people: Guest[];
  alive: boolean;
  leaving: boolean;
  left: number;
  goal: { e: number; k: number } | null;
  inside: boolean;
  seen: number[];
  stops: number;
}
type Spot = [number, number, number, number, number];
interface Target {
  e: number;
  /** For each of them: x, z, heading, way, metres along it. */
  spots: Spot[];
  kind: 'look' | 'inside' | 'stand' | 'out';
}

export class Guests {
  readonly groups: Group[] = [];
  private readonly rng: Rng;
  private readonly len: number[];
  private readonly from: [number, number, number][][];
  private readonly taken: Uint8Array[];
  private settled = false;

  constructor(
    private readonly zoo: ZooFile,
    seed: number,
  ) {
    this.rng = new Rng(seed);
    this.len = zoo.ways.map((w) => length(w));
    this.from = Array.from({ length: zoo.nodes.length / 2 }, () => []);
    for (let w = 0; w < zoo.ways.length; w++) {
      const [a, b] = [zoo.ends[2 * w]!, zoo.ends[2 * w + 1]!];
      this.from[a]!.push([b, w, this.len[w]!]);
      this.from[b]!.push([a, w, this.len[w]!]);
    }
    this.taken = zoo.enclosures.map((e) => new Uint8Array(e.look.length));
    let id = 0;
    for (let g = 0; g < GROUPS; g++) {
      const r = this.rng.next();
      // two thirds come with children (an estimate)
      const kids = r < 0.66 ? 1 + Math.floor(this.rng.next() * 2.4) : 0;
      const grown = kids ? (this.rng.next() < 0.75 ? 2 : 1) : 1 + Math.floor(this.rng.next() * 2.6);
      const pram = kids > 0 && this.rng.next() < 0.36;
      const people: Guest[] = [];
      for (let i = 0; i < grown + kids; i++)
        people.push({ id: 7001 + 13 * id++, x: 0, z: 0, heading: 0, size: i < grown ? 1 : 0.56 + 0.3 * this.rng.next(), child: i >= grown, pram: pram && i === 0, shown: 0, doing: 'walks', walking: false, line: [], at: 0, s: 0, side: 0, face: 0, way: 0, along: 0 }); // prettier-ignore
      this.groups.push({ n: g, people, alive: false, leaving: false, left: 0, goal: null, inside: false, seen: [], stops: 0 }); // prettier-ignore
    }
  }

  /** `share` 0–1 of all groups are in; `calls`: enclosures where a keeper feeds and talks. */
  update(dt: number, share: number, calls: ReadonlyMap<string, number>): void {
    const want = Math.round(share * GROUPS);
    if (!this.settled) this.settle(want);
    let alive = 0;
    for (const g of this.groups) if (g.alive && !g.leaving) alive++;
    if (alive < want) {
      // a few at a time, or an entrance would be crowded in one moment
      const g = this.groups.find((q) => !q.alive);
      if (g && this.rng.next() < dt * Math.min(2, 0.1 * (want - alive))) this.enter(g);
    } else if (alive > want + 4) {
      const g = this.groups.find((q) => q.alive && !q.leaving && q.left > 0 && !q.inside);
      if (g && this.rng.next() < dt * 0.4 * (alive - want)) g.leaving = true;
    }
    for (const g of this.groups) if (g.alive) this.step(g, dt, calls);
  }

  /** The people there would be now, spread over the zoo: nobody has been looking. */
  settle(want: number): void {
    this.settled = true;
    for (const t of this.taken) t.fill(0);
    for (const g of this.groups) {
      g.alive = false;
      for (const p of g.people) p.shown = 0;
    }
    for (const g of this.groups.slice(0, want)) {
      const t = this.lookAt(g, null, null);
      if (!t) continue;
      g.alive = true;
      g.leaving = g.inside = false;
      g.stops = Math.floor(this.rng.next() * 12);
      this.arrive(g, t);
      g.left *= this.rng.next();
      for (const [i, p] of g.people.entries()) {
        [p.x, p.z, p.heading] = t.spots[i]!;
        p.shown = 1;
        p.line = [];
        p.walking = false;
        p.doing = 'looks';
      }
    }
  }

  /** Someone else is to be let in when the camera comes back after long. */
  forget(): void {
    this.settled = false;
  }

  private enter(g: Group): void {
    // half come by the main entrance (an estimate)
    const E = this.zoo.entrances;
    const e = this.rng.next() < 0.5 ? E[0]! : E[Math.floor(this.rng.next() * E.length)]!;
    Object.assign(g, { alive: true, leaving: false, inside: false, left: 0, goal: null, seen: [], stops: 0 }); // prettier-ignore
    for (const [i, p] of g.people.entries()) Object.assign(p, { x: e.x + 0.6 * (i % 2), z: e.z + 0.5 * i, shown: 0, line: [], doing: 'walks', walking: false, way: e.way, along: e.at }); // prettier-ignore
  }

  private spotsOf(e: number, k: number, n: number): Spot[] | null {
    const look = this.zoo.enclosures[e]!.look;
    const out: Spot[] = [];
    const [bx, bz] = [look[k]![0], look[k]![1]];
    for (let q = 0; q < look.length && out.length < n; q++) {
      const j = (k + q) % look.length;
      if (this.taken[e]![j]) continue;
      if (Math.hypot(look[j]![0] - bx, look[j]![1] - bz) > 9) continue;
      out.push([...look[j]!]);
      this.picked.push(j);
    }
    // the others stand behind the first
    const first = out.length;
    if (!first || first < Math.min(2, n)) {
      this.picked.length = 0;
      return null;
    }
    while (out.length < n) {
      const [x, z, a, w, m] = out[out.length % first]!;
      out.push([
        x - 0.8 * Math.cos(a) + 0.35 * Math.sin(a),
        z - 0.8 * Math.sin(a) - 0.35 * Math.cos(a),
        a,
        w,
        m,
      ]);
    }
    return out;
  }
  private readonly picked: number[] = [];

  /** An enclosure not far away that they have not seen yet, with room before it. */
  private lookAt(
    g: Group,
    x: number | null,
    z: number | null,
    calls?: ReadonlyMap<string, number>,
  ): Target | null {
    let best: Target | null = null;
    let least = Infinity;
    for (let q = 0; q < 14; q++) {
      const e = Math.floor(this.rng.next() * this.zoo.enclosures.length);
      const E = this.zoo.enclosures[e]!;
      if (!E.look.length || !E.animals.length || g.seen.includes(e)) continue;
      const k = Math.floor(this.rng.next() * E.look.length);
      const [lx, lz] = E.look[k]!;
      // a talk draws those who are near
      let d = x === null ? this.rng.next() : Math.hypot(lx - x, lz - z!) + 40 * this.rng.next();
      if (calls?.has(E.id)) d *= 0.3;
      if (d >= least) continue;
      this.picked.length = 0;
      const spots = this.spotsOf(e, k, g.people.length);
      if (!spots) continue;
      least = d;
      best = { e, spots, kind: 'look' };
      this.hold = [...this.picked];
    }
    if (best) for (const j of this.hold) this.taken[best.e]![j] = 1;
    return best;
  }
  private hold: number[] = [];

  private plan(g: Group, calls: ReadonlyMap<string, number>): void {
    const lead = g.people[0]!;
    let t: Target | null = null;
    const out = g.leaving || g.stops > 16;
    if (out) {
      let near = Infinity;
      for (const e of this.zoo.entrances) {
        const d = Math.hypot(e.x - lead.x, e.z - lead.z);
        if (d < near) [near, t] = [d, { e: -1, spots: g.people.map((_, i): Spot => [e.x + 0.5 * i, e.z, 0, e.way, e.at]), kind: 'out' }]; // prettier-ignore
      }
    } else if (this.rng.next() < 0.13) {
      const list = this.zoo.places.filter((p) => Math.hypot(p.x - lead.x, p.z - lead.z) < 260);
      const p = list[Math.floor(this.rng.next() * list.length)];
      if (p) {
        const goesIn = p.k === 'food' || p.k === 'wc' || p.k === 'shop';
        const [x, z] = pointAt(this.zoo.ways[p.way]!, p.at);
        const a = Math.atan2(p.z - z, p.x - x);
        // up to the door, or beside the path before the board, the slide or the table; not into a yard
        let near = Math.min(Math.hypot(p.x - x, p.z - z), goesIn ? 6 : 1.4);
        while (near > 0.6 && this.inYard(x + (near + 0.6) * Math.cos(a), z + (near + 0.6) * Math.sin(a)))
          near -= 0.5;
        const [ux, uz] = [Math.cos(a), Math.sin(a)];
        const spots = g.people.map((_, i): Spot => {
          const by = goesIn ? 0.3 * (i % 2) : 0.6 * ((i + 1) >> 1) * (i % 2 ? 1 : -1);
          return [x + near * ux + by * uz, z + near * uz - by * ux, a, p.way, p.at];
        });
        t = { e: -1, kind: goesIn ? 'inside' : 'stand', spots };
      }
    }
    t ??= this.lookAt(g, lead.x, lead.z, calls);
    if (!t) {
      g.left = 5;
      return;
    }
    const pram = g.people.some((p) => p.pram);
    const own = g.people.map((p, i) => this.route(p.way, p.along, t.spots[i]![3], t.spots[i]![4], pram));
    if (own.some((l) => !l)) {
      this.free(t);
      g.left = 5;
      return;
    }
    this.release(g);
    this.hold = t.kind === 'look' ? this.hold : [];
    this.arrive(g, t);
    g.left = -1;
    for (const [i, p] of g.people.entries()) {
      p.side = (i % 2 ? 1 : -1) * SIDE_M * (i < 2 ? 1 : 0.5) + 0.12 * (this.rng.next() - 0.5);
      p.line = [p.x, p.z, ...shifted(own[i]!, p.side), t.spots[i]![0], t.spots[i]![1]];
      p.face = t.spots[i]![2];
      // the second pair walks behind the first
      p.s = -0.9 * (i >> 1);
      p.at = 0;
      p.doing = 'walks';
    }
  }

  private arrive(g: Group, t: Target): void {
    g.goal = t.e >= 0 ? { e: t.e, k: 0 } : null;
    this.held.set(g.n, t.e >= 0 ? this.hold.slice() : []);
    for (const [i, p] of g.people.entries()) [p.way, p.along] = [t.spots[i]![3], t.spots[i]![4]];
    g.stops++;
    if (t.e >= 0) {
      g.seen.push(t.e);
      if (g.seen.length > 14) g.seen.shift();
    }
    this.kind.set(g.n, t.kind);
    g.left = 14 + 34 * this.rng.next();
  }
  private readonly held = new Map<number, number[]>();
  private readonly kind = new Map<number, Target['kind']>();

  private inYard(x: number, z: number): boolean {
    return this.zoo.enclosures.some((e) => !e.walk.length && inRing(e.ring, x, z));
  }

  private release(g: Group): void {
    if (g.goal) for (const j of this.held.get(g.n) ?? []) this.taken[g.goal.e]![j] = 0;
    this.held.set(g.n, []);
  }
  private free(t: Target): void {
    if (t.e >= 0) for (const j of this.hold) this.taken[t.e]![j] = 0;
  }

  private step(g: Group, dt: number, calls: ReadonlyMap<string, number>): void {
    let there = true;
    for (const p of g.people) {
      if (p.line.length) {
        this.walk(p, dt);
        there &&= !p.line.length;
      }
      p.shown = Math.min(1, Math.max(0, p.shown + (g.inside && !p.line.length ? -dt : dt) / FADE_S));
    }
    if (!there) return;
    const kind = this.kind.get(g.n);
    if (g.left < 0) {
      // all have come
      g.left = kind === 'inside' ? 60 + 90 * this.rng.next() : 12 + 34 * this.rng.next();
      if (g.goal && calls.has(this.zoo.enclosures[g.goal.e]!.id)) g.left += 60;
      g.inside = kind === 'inside' || kind === 'out';
      if (kind === 'out') g.left = 3;
      for (const p of g.people) p.doing = kind === 'look' ? 'looks' : kind === 'stand' ? 'waits' : 'inside';
      return;
    }
    g.left -= dt;
    if (kind === 'look' && this.rng.next() < dt * 0.12) {
      const p = g.people[Math.floor(this.rng.next() * g.people.length)]!;
      if (!p.child && !p.pram) p.doing = p.doing === 'photo' ? 'looks' : 'photo';
    }
    if (g.left > 0) return;
    if (kind === 'out' && g.inside) {
      g.alive = false;
      this.release(g);
      return;
    }
    g.inside = false;
    this.plan(g, calls);
  }

  private walk(p: Guest, dt: number): void {
    const l = p.line;
    p.walking = true;
    let ds = WALK * dt;
    if (p.s < 0) {
      // waits a moment, so that they go one pair after the other
      p.s += ds;
      p.walking = false;
      return;
    }
    while (ds > 0) {
      const i = p.at;
      if (i + 3 >= l.length) {
        p.line = [];
        p.walking = false;
        p.heading = p.face;
        return;
      }
      const [dx, dz] = [l[i + 2]! - p.x, l[i + 3]! - p.z];
      const d = Math.hypot(dx, dz);
      if (d <= ds) {
        [p.x, p.z] = [l[i + 2]!, l[i + 3]!];
        p.at += 2;
        ds -= d;
        continue;
      }
      p.x += (dx / d) * ds;
      p.z += (dz / d) * ds;
      const turn = Math.atan2(dz, dx) - p.heading;
      p.heading += (turn - 2 * Math.PI * Math.round(turn / (2 * Math.PI))) * Math.min(1, 6 * dt);
      ds = 0;
    }
  }

  /** The shortest way between two points of the net as x, z points; null when there is none. */
  route(wa: number, sa: number, wb: number, sb: number, pram: boolean): number[] | null {
    const { ways, ends, steps } = this.zoo;
    if (wa === wb) return piece(ways[wa]!, sa, sb);
    const N = this.from.length;
    const cost = new Float64Array(N).fill(Infinity);
    const via = new Int32Array(N).fill(-1);
    const done = new Uint8Array(N);
    const heap: [number, number][] = [];
    const push = (c: number, n: number, w: number): void => {
      if (c >= cost[n]!) return;
      cost[n] = c;
      via[n] = w;
      heap.push([c, n]);
      for (let i = heap.length - 1; i > 0;) {
        const q = (i - 1) >> 1;
        if (heap[q]![0] <= heap[i]![0]) break;
        [heap[q], heap[i]] = [heap[i]!, heap[q]!];
        i = q;
      }
    };
    const pop = (): [number, number] => {
      const top = heap[0]!;
      const last = heap.pop()!;
      if (heap.length) {
        heap[0] = last;
        for (let i = 0; ;) {
          let q = 2 * i + 1;
          if (q >= heap.length) break;
          if (q + 1 < heap.length && heap[q + 1]![0] < heap[q]![0]) q++;
          if (heap[i]![0] <= heap[q]![0]) break;
          [heap[q], heap[i]] = [heap[i]!, heap[q]!];
          i = q;
        }
      }
      return top;
    };
    const price = (w: number): number => (steps[w] ? (pram ? STEP_COST : 1.15) : 1);
    push(sa * price(wa), ends[2 * wa]!, wa);
    push((this.len[wa]! - sa) * price(wa), ends[2 * wa + 1]!, wa);
    const [ea, eb] = [ends[2 * wb]!, ends[2 * wb + 1]!];
    while (heap.length && !(done[ea] && done[eb])) {
      const [c, n] = pop();
      if (done[n]) continue;
      done[n] = 1;
      for (const [m, w, l] of this.from[n]!) if (!done[m]) push(c + l * price(w), m, w);
    }
    const [ca, cb] = [cost[ea]! + sb, cost[eb]! + this.len[wb]! - sb];
    if (!Number.isFinite(Math.min(ca, cb))) return null;
    let n = ca < cb ? ea : eb;
    const parts: number[][] = [piece(ways[wb]!, n === ea ? 0 : this.len[wb]!, sb)];
    for (let guard = 0; guard < N; guard++) {
      const w = via[n]!;
      const before = ends[2 * w] === n ? ends[2 * w + 1]! : ends[2 * w]!;
      if (w === wa && Math.abs(cost[n]! - (n === ends[2 * w] ? sa : this.len[w]! - sa) * price(w)) < 1e-6) {
        parts.unshift(piece(ways[wa]!, sa, n === ends[2 * w] ? 0 : this.len[wa]!));
        break;
      }
      parts.unshift(n === ends[2 * w + 1] ? ways[w]! : backwards(ways[w]!));
      n = before;
    }
    return parts.flat();
  }

  *people(): Iterable<Guest> {
    for (const g of this.groups) if (g.alive) yield* g.people;
  }
}

export function length(w: readonly number[]): number {
  let l = 0;
  for (let i = 2; i < w.length; i += 2) l += Math.hypot(w[i]! - w[i - 2]!, w[i + 1]! - w[i - 1]!);
  return l;
}
export function pointAt(w: readonly number[], s: number): [number, number] {
  for (let i = 2; i < w.length; i += 2) {
    const l = Math.hypot(w[i]! - w[i - 2]!, w[i + 1]! - w[i - 1]!);
    if (s <= l && l > 0) return [w[i - 2]! + ((w[i]! - w[i - 2]!) * s) / l, w[i - 1]! + ((w[i + 1]! - w[i - 1]!) * s) / l]; // prettier-ignore
    s -= l;
  }
  return [w[w.length - 2]!, w[w.length - 1]!];
}
const backwards = (w: readonly number[]): number[] => {
  const out: number[] = [];
  for (let i = w.length - 2; i >= 0; i -= 2) out.push(w[i]!, w[i + 1]!);
  return out;
};
/** The part of a way from `a` to `b` metres, backwards too. */
function piece(w: readonly number[], a: number, b: number): number[] {
  const [lo, hi] = [Math.min(a, b), Math.max(a, b)];
  const out: number[] = [...pointAt(w, lo)];
  let s = 0;
  for (let i = 2; i < w.length; i += 2) {
    s += Math.hypot(w[i]! - w[i - 2]!, w[i + 1]! - w[i - 1]!);
    if (s > lo && s < hi) out.push(w[i]!, w[i + 1]!);
  }
  out.push(...pointAt(w, hi));
  return a <= b ? out : backwards(out);
}
/** The line beside a line. */
function shifted(l: readonly number[], by: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < l.length; i += 2) {
    const [a, b] = [Math.max(0, i - 2), Math.min(l.length - 2, i + 2)];
    const [dx, dz] = [l[b]! - l[a]!, l[b + 1]! - l[a + 1]!];
    const d = Math.hypot(dx, dz);
    if (d < 1e-6) continue;
    out.push(l[i]! - (dz / d) * by, l[i + 1]! + (dx / d) * by);
  }
  return out;
}
