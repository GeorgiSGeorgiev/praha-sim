// What the animals of one enclosure do. They only go along the ways that the pipeline checked (zoo/nav.py: inside every
// barrier, with room for the body, off rocks, walls and trees), and a way is taken only when nobody else stands or
// walks there. So none leaves, none walks through a thing or another. No three.js here: tests/unit/zoo runs it bare.
import { Rng } from '../../core/rng';
import { inRing, PLACE, type AnimalGroup, type Enclosure, type SpeciesRow } from './data';
import { barriersOf, room } from './sign-spot';
import {
  DRAFT,
  FLIES,
  flyPace,
  GRAZE,
  HERD,
  pace,
  restShare,
  SITS,
  STANDS,
  swimPace,
  WADES,
  WET,
} from './ways-of';

export type GroundOf = (x: number, z: number) => number;
export interface Shape {
  /** Front and hind feet, belly (m); a step (m); head down to eat (rad). */
  front: number;
  hind: number;
  belly: number;
  stride: number;
  graze: number;
  gait: number;
}
export interface Times {
  hour: number;
  /** Too cold for those that need warmth. */
  cold: boolean;
  /** Food is being put out here now. */
  fed: boolean;
}
/** A pool: its rings, and the height of its water (NaN: not known yet). */
export interface Pool {
  rings: number[][];
  level: number;
}

export type Doing = 'walks' | 'eats' | 'stands' | 'rests' | 'swims' | 'sits high' | 'flies' | 'is inside';
const enum Next {
  Stay,
  Go,
}
/** A turn on the spot is over when it points so close (rad). */
const TURNED = 0.14;
/** Turns less than this are taken while walking on. */
const EASY = 0.55;
/** Heights further apart than this do not touch. */
const OVER_M = 0.8;
const FADE_S = 1.4;

export interface Animal {
  group: number;
  species: string;
  row: SpeciesRow;
  male: boolean;
  young: boolean;
  scale: number;
  shape: Shape;
  /** Where it is, or came from; where it goes (-1: nowhere). */
  at: number;
  to: number;
  /** Along the way (m), its length. */
  s: number;
  len: number;
  /** The places still to pass. */
  route: number[];
  /** The rest of what it does now (s). */
  left: number;
  doing: Doing;
  aim: Next;
  x: number;
  y: number;
  z: number;
  heading: number;
  pitch: number;
  /** Pose: steps (cycles), how much it walks, head down and to the side, lying (or sitting, negative), wings. */
  phase: number;
  walk: number;
  head: number;
  headTo: number;
  look: number;
  lookTo: number;
  lie: number;
  wings: number;
  /** 1 there, 0 inside the house. */
  shown: number;
  inside: boolean;
  /** Speed now (m/s). */
  v: number;
  stale: boolean;
}

const wrap = (a: number): number => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
const toward = (v: number, to: number, by: number): number =>
  Math.abs(to - v) <= by ? to : v + Math.sign(to - v) * by;

/** Distance between two straight ways in plan. */
export function apart(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  cx: number,
  cz: number,
  dx: number,
  dz: number,
): number {
  // prettier-ignore
  const side = (px: number, pz: number, qx: number, qz: number, rx: number, rz: number): number =>
    (qx - px) * (rz - pz) - (qz - pz) * (rx - px);
  const [a, b] = [side(ax, az, bx, bz, cx, cz), side(ax, az, bx, bz, dx, dz)];
  const [c, d] = [side(cx, cz, dx, dz, ax, az), side(cx, cz, dx, dz, bx, bz)];
  if (a * b < 0 && c * d < 0) return 0;
  return Math.min(
    off(ax, az, cx, cz, dx, dz),
    off(bx, bz, cx, cz, dx, dz),
    off(cx, cz, ax, az, bx, bz),
    off(dx, dz, ax, az, bx, bz),
  );
}
function off(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const [dx, dz] = [bx - ax, bz - az];
  const l = dx * dx + dz * dz;
  const t = l > 0 ? Math.min(1, Math.max(0, ((px - ax) * dx + (pz - az) * dz) / l)) : 0;
  return Math.hypot(px - ax - t * dx, pz - az - t * dz);
}

/** Distance from a point to a closed line [x, z, …]. */
function edge(ring: readonly number[], x: number, z: number): number {
  let d = Infinity;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2)
    d = Math.min(d, off(x, z, ring[j]!, ring[j + 1]!, ring[i]!, ring[i + 1]!));
  return d;
}

/** Half the room a body takes, turning on the spot and walking (m). */
const round = (a: Animal): number => 0.42 * a.row.L * a.scale;
const slim = (a: Animal): number => Math.min(0.2 * a.row.L, 0.3 * a.row.H + 0.1) * a.scale;

/** From its middle to its nose, as a share of the body's length (a hippo's head is a quarter of it). */
export const NOSE = 0.55;

/** So much of it may lie on the bank of a pool, where nothing stands in the way. */
const BANK = NOSE - 0.42;

/** Room a keeper takes. */
const GUEST_R = 0.6;

export class Herd {
  /** A keeper in the yard, from the gate to where they work: the animals keep off that way. */
  guest: { x: number; z: number; tx: number; tz: number } | null = null;
  readonly animals: Animal[] = [];
  private readonly rng: Rng;
  private readonly near: number[][][];
  private readonly doors: number[];
  /** Per kind and place: whether the whole body has room there whichever way it turns. */
  private readonly roomy: boolean[][];

  constructor(
    readonly e: Enclosure,
    species: Record<string, SpeciesRow>,
    shapeOf: (id: string, male: boolean) => Shape,
    private readonly ground: GroundOf,
    readonly pools: Pool[],
    seed: number,
  ) {
    this.rng = new Rng(seed);
    this.near = e.animals.map((g) => {
      const out: number[][] = Array.from({ length: g.p.length / 4 }, () => []);
      for (let i = 0; i < g.w.length; i += 2) {
        out[g.w[i]!]!.push(g.w[i + 1]!);
        out[g.w[i + 1]!]!.push(g.w[i]!);
      }
      return out;
    });
    this.doors = e.animals.map((g) => this.of(g, PLACE.door)[0] ?? -1);
    this.roomy = e.animals.map((g) => this.roomOf(g, species[g.s]));
    for (const [k, g] of e.animals.entries()) {
      const row = species[g.s];
      if (!row || !g.p.length) continue;
      for (const [which, n] of g.n.entries())
        for (let i = 0; i < n; i++) {
          const male = which === 0;
          const young = which === 2;
          this.animals.push({
            group: k, species: g.s, row, male, young, shape: shapeOf(g.s, male),
            scale: (young ? 0.5 + 0.15 * this.rng.next() : male ? 1 : 0.93) * (0.95 + 0.1 * this.rng.next()),
            at: 0, to: -1, s: 0, len: 0, route: [], left: 0, doing: 'stands', aim: Next.Stay,
            x: 0, y: NaN, z: 0, heading: 0, pitch: 0, phase: this.rng.next(), walk: 0,
            head: 0, headTo: 0, look: 0, lookTo: 0, lie: 0, wings: 0, shown: 0, inside: true, v: 0, stale: true,
          }); // prettier-ignore
        }
    }
  }

  /**
   * Open places on land were laid out with room to turn. A trough can stand close to the fence, and a place in a pool
   * right at the bank: a long body that stops there sticks through the one or in the other. Such places are only
   * passed. In a yard or a pool too small for the body the best places it has will do.
   */
  private roomOf(g: AnimalGroup, row: SpeciesRow | undefined): boolean[] {
    const kinds = Array.from({ length: g.p.length / 4 }, (_, i) => g.p[4 * i + 2]!);
    const walls = barriersOf(this.e);
    const to = kinds.map((kind, i) => {
      const [x, z] = [g.p[4 * i]!, g.p[4 * i + 1]!];
      // to the barriers as thick as they are drawn: boulders reach a metre into the yard
      let d = Math.min(edge(this.e.ring, x, z), room(walls, x, z));
      // (those that wade stand in the shallows, but not over the fence)
      if (kind === PLACE.water && row && !WADES.has(row.form))
        for (const q of [...this.pools.map((p) => p.rings), ...(this.e.ponds ?? [])])
          if (inRing(q[0]!, x, z)) for (const ring of q) d = Math.min(d, edge(ring, x, z) + BANK * row.L);
      return d;
    });
    const best = (kind: number): number => Math.max(0, ...to.filter((_, i) => kinds[i] === kind));
    const most = [best(PLACE.land), best(PLACE.water)];
    const nose = NOSE * (row?.L ?? 0) + 0.1;
    return to.map((d, i) => {
      const kind = kinds[i]!;
      if (kind === PLACE.water) return d >= Math.min(nose, 0.85 * most[1]!);
      if (kind === PLACE.feed || kind === PLACE.rest) return d >= Math.min(nose, 0.85 * most[0]!);
      return true;
    });
  }

  private of(g: AnimalGroup, kind: number): number[] {
    const out: number[] = [];
    for (let i = 0; i < g.p.length / 4; i++) if (g.p[4 * i + 2] === kind) out.push(i);
    return out;
  }
  private g(a: Animal): AnimalGroup {
    return this.e.animals[a.group]!;
  }
  private kind(a: Animal, n: number): number {
    return this.g(a).p[4 * n + 2]!;
  }
  /** Whether it belongs in the house now. */
  private home(a: Animal, t: Times): boolean {
    return !!a.row.winter && t.cold;
  }

  /** Everyone in a likely place at once: when nobody has been looking. */
  settle(t: Times): void {
    for (const a of this.animals) {
      a.inside = true;
      a.shown = 0;
      a.to = -1;
      a.route.length = 0;
      a.walk = a.v = 0;
    }
    for (const a of this.animals) {
      if (this.home(a, t)) continue;
      const g = this.g(a);
      const n = g.p.length / 4;
      const first = Math.floor(this.rng.next() * n);
      const up = FLIES.has(a.row.form) && this.of(g, PLACE.perch).length > 0;
      for (let q = 0; q < 2 * n && a.inside; q++) {
        const k = (first + q) % n;
        const kind = g.p[4 * k + 2]!;
        if (kind === PLACE.door || !this.roomy[a.group]![k] || (up && q < n && kind !== PLACE.perch))
          continue;
        if (!this.free(a, k, k)) continue;
        a.at = k;
        a.inside = false;
        a.shown = 1;
        [a.x, a.z] = [g.p[4 * k]!, g.p[4 * k + 1]!];
        a.heading = this.rng.next() * 6.28;
      }
      if (a.inside) continue;
      this.decide(a, t);
      a.route.length = 0;
      a.aim = Next.Stay;
      a.left *= this.rng.next();
      a.head = a.headTo;
      a.lie = this.lies(a);
      a.stale = true;
    }
  }

  /** Whether nobody is in the way of `a` between two of its places. */
  private free(a: Animal, from: number, to: number): boolean {
    const p = this.g(a).p;
    const [ax, az, bx, bz] = [p[4 * from]!, p[4 * from + 1]!, p[4 * to]!, p[4 * to + 1]!];
    const lo = Math.min(p[4 * from + 3]!, p[4 * to + 3]!);
    const hi = Math.max(p[4 * from + 3]!, p[4 * to + 3]!);
    const k = this.guest;
    if (k && lo < 2 && apart(ax, az, bx, bz, k.x, k.z, k.tx, k.tz) < round(a) + GUEST_R) return false;
    for (const b of this.animals) {
      if (b === a || b.inside) continue;
      const q = this.g(b).p;
      const end = b.to < 0 ? b.at : b.to;
      const [cx, cz, dx, dz] = [q[4 * b.at]!, q[4 * b.at + 1]!, q[4 * end]!, q[4 * end + 1]!];
      const [bl, bh] = [
        Math.min(q[4 * b.at + 3]!, q[4 * end + 3]!),
        Math.max(q[4 * b.at + 3]!, q[4 * end + 3]!),
      ];
      if (lo > bh + OVER_M || bl > hi + OVER_M) continue;
      if (apart(ax, az, bx, bz, cx, cz, dx, dz) < slim(a) + slim(b)) return false;
      // where one stops it turns
      const both = round(a) + round(b);
      if (Math.hypot(bx - dx, bz - dz) < both) return false;
      if (off(dx, dz, ax, az, bx, bz) < round(b) + slim(a) || off(bx, bz, cx, cz, dx, dz) < round(a) + slim(b)) return false; // prettier-ignore
    }
    return true;
  }

  /** The way to a place through the net, without its first; empty when there is none. By roomy places if it can. */
  private path(a: Animal, to: number, not = -1): number[] {
    const way = this.through(a, to, not, true);
    return way.length || a.at === to ? way : this.through(a, to, not, false);
  }
  private through(a: Animal, to: number, not: number, roomy: boolean): number[] {
    const room = this.roomy[a.group]!;
    const near = this.near[a.group]!;
    const from = new Int16Array(near.length).fill(-1);
    from[a.at] = a.at;
    const list = [a.at];
    for (let i = 0; i < list.length; i++) {
      const n = list[i]!;
      if (n === to) break;
      for (const m of near[n]!)
        if (
          from[m]! < 0 &&
          m !== not &&
          (m === to || (this.kind(a, m) !== PLACE.door && (!roomy || room[m])))
        ) {
          from[m] = n;
          list.push(m);
        }
    }
    if (from[to]! < 0) return [];
    const out: number[] = [];
    for (let n = to; n !== a.at; n = from[n]!) out.unshift(n);
    return out;
  }

  private lies(a: Animal): number {
    if (a.doing !== 'rests' || STANDS.has(a.row.form)) return 0;
    const k = this.kind(a, a.at);
    if (k === PLACE.water) return 0;
    return SITS.has(a.row.form) && (k === PLACE.perch || (a.phase * 7) % 1 < 0.6) ? -1 : 1;
  }

  /** What next: a place to go to, or something to do here. */
  private decide(a: Animal, t: Times): void {
    const r = this.rng;
    const form = a.row.form;
    const day = t.hour >= 7 && t.hour < 20;
    const g = this.g(a);
    if (this.home(a, t)) {
      const d = this.doors[a.group]!;
      if (d >= 0 && a.at !== d) a.route = this.path(a, d);
      a.aim = Next.Go;
      return;
    }
    const kind = this.kind(a, a.at);
    const wet = kind === PLACE.water;
    let goal = -1;
    const pick = (list: number[]): number => (list.length ? list[Math.floor(r.next() * list.length)]! : -1);
    const wants = r.next();
    const rests = wants < restShare(form, day);
    const room = this.roomy[a.group]!;
    const some = (kind: number): number[] => this.of(g, kind).filter((k) => room[k]);
    if (!room[a.at]) goal = pick(some(wet ? PLACE.water : PLACE.land));
    else if (t.fed) goal = pick(some(PLACE.feed));
    else if (!rests && a.aim === Next.Stay && r.next() < (a.young ? 0.85 : 0.6)) {
      const share = WET[form];
      if (FLIES.has(form)) goal = pick(this.of(g, r.next() < 0.8 ? PLACE.perch : PLACE.land));
      else if (share !== undefined && r.next() < share) goal = pick(some(PLACE.water));
      else {
        const u = r.next();
        goal = pick(some(u < 0.12 ? PLACE.feed : u < 0.35 ? PLACE.perch : PLACE.land));
        if (HERD.has(form)) goal = this.together(a, goal);
      }
    } else if (rests && a.doing !== 'rests' && r.next() < 0.5)
      goal = pick(some(r.next() < 0.5 ? PLACE.rest : PLACE.land));
    if (goal >= 0 && goal !== a.at) {
      a.route = this.path(a, goal);
      let far = Math.min(7, a.route.length);
      while (far < a.route.length && !room[a.route[far - 1]!]) far++;
      a.route.length = far;
      if (a.route.length) {
        a.aim = Next.Go;
        return;
      }
    }
    a.aim = Next.Stay;
    a.headTo = 0;
    a.lookTo = 0;
    if (wet) {
      a.doing = 'swims';
      a.left = 4 + 14 * r.next();
      if (WADES.has(form) || form === 'pelican') a.headTo = r.next() < 0.6 ? a.shape.graze : 0;
    } else if (kind === PLACE.perch) {
      a.doing = rests ? 'rests' : 'sits high';
      a.left = (rests ? 60 : 12) + 40 * r.next();
    } else if (rests) {
      a.doing = 'rests';
      a.left = 50 + 160 * r.next();
    } else if (kind === PLACE.feed || (GRAZE.has(form) && r.next() < 0.75)) {
      a.doing = 'eats';
      a.headTo = a.shape.graze;
      a.left = 9 + 26 * r.next();
    } else {
      a.doing = 'stands';
      a.lookTo = (r.next() - 0.5) * 1.1;
      a.left = 4 + 12 * r.next();
    }
  }

  /** Of a few places the one nearest to the others of its kind. */
  private together(a: Animal, goal: number): number {
    let [x, z, n] = [0, 0, 0];
    for (const b of this.animals)
      if (b.group === a.group && b !== a && !b.inside) {
        x += b.x;
        z += b.z;
        n++;
      }
    if (!n) return goal;
    const p = this.g(a).p;
    const land = this.of(this.g(a), PLACE.land);
    let best = Infinity;
    for (let q = 0; q < 3 && land.length; q++) {
      const k = land[Math.floor(this.rng.next() * land.length)]!;
      const d = Math.hypot(p[4 * k]! - x / n, p[4 * k + 1]! - z / n);
      if (d < best) [best, goal] = [d, k];
    }
    return goal;
  }

  update(dt: number, t: Times): void {
    if (dt <= 0) return;
    for (const a of this.animals) this.step(a, dt, t);
  }

  private step(a: Animal, dt: number, t: Times): void {
    if (a.inside) return this.inHouse(a, dt, t);
    // dissolves in after the door, and out before it
    const door = a.to >= 0 && this.kind(a, a.to) === PLACE.door && a.len - a.s < Math.max(0.6, 0.6 * a.row.L);
    const leaves = door || (this.home(a, t) && this.doors[a.group]! < 0);
    a.shown = toward(a.shown, leaves ? 0 : 1, dt / FADE_S);
    if (leaves && a.shown === 0) {
      a.inside = true;
      a.at = a.to >= 0 ? a.to : a.at;
      a.to = -1;
      a.v = a.walk = 0;
      a.doing = 'is inside';
      a.left = 20 + 60 * this.rng.next();
      return;
    }
    const flying = a.to >= 0 && a.doing === 'flies';
    a.wings = toward(a.wings, flying ? 1 : 0, dt / 0.35);
    a.lie = toward(a.lie, a.to < 0 && a.aim === Next.Stay ? this.lies(a) : 0, dt / (1.2 + 0.5 * a.row.H));
    a.head = toward(
      a.head,
      a.to < 0 && a.aim === Next.Stay ? a.headTo : 0,
      dt * Math.min(1.1, 0.9 / Math.sqrt(a.row.H * a.scale + 0.1)),
    );
    a.look = toward(a.look, a.to < 0 ? a.lookTo : 0, dt * 0.5);
    if (a.to >= 0) return this.walkOn(a, dt);
    a.walk = toward(a.walk, 0, dt / 0.35);
    a.v = 0;
    if (a.aim === Next.Go) {
      if (!a.route.length) {
        a.aim = Next.Stay;
        a.left = 1;
        return;
      }
      if (Math.abs(a.lie) < 0.05 && a.head < 0.12) this.setOff(a, dt);
      return;
    }
    a.left -= dt;
    // it looks round now and then while it stands
    if (a.doing === 'stands' && this.rng.next() < dt * 0.15) a.lookTo = (this.rng.next() - 0.5) * 1.1;
    if (a.left <= 0) this.decide(a, t);
    if (a.stale) this.lay(a);
  }

  private inHouse(a: Animal, dt: number, t: Times): void {
    a.left -= dt;
    if (this.home(a, t) || a.left > 0) return;
    a.left = 6 + 8 * this.rng.next();
    const g = this.g(a);
    const d = this.doors[a.group]!;
    const first = d >= 0 ? this.near[a.group]![d]![0] : Math.floor((this.rng.next() * g.p.length) / 4);
    if (
      first === undefined ||
      (d < 0 && !(this.roomy[a.group]![first] && this.free(a, first, first))) ||
      (d >= 0 && !this.free(a, d, first))
    )
      return;
    a.at = d >= 0 ? d : first;
    [a.x, a.z] = [g.p[4 * a.at]!, g.p[4 * a.at + 1]!];
    a.inside = false;
    a.shown = 0;
    a.doing = 'stands';
    a.aim = Next.Stay;
    a.lie = a.head = 0;
    if (d >= 0) {
      a.heading = Math.atan2(g.p[4 * first + 1]! - a.z, g.p[4 * first]! - a.x);
      a.route = [first];
      a.aim = Next.Go;
    }
    a.stale = true;
    this.lay(a);
  }

  /** Turns toward the next place and starts when the way is free. */
  private setOff(a: Animal, dt: number): void {
    const p = this.g(a).p;
    const n = a.route[0]!;
    const [dx, dz] = [p[4 * n]! - a.x, p[4 * n + 1]! - a.z];
    const len = Math.hypot(dx, dz);
    const turn = len > 0.05 ? wrap(Math.atan2(dz, dx) - a.heading) : 0;
    if (Math.abs(turn) > TURNED) {
      const rate = Math.min(2.4, 1.5 / Math.sqrt(a.row.L * a.scale + 0.15));
      const by = Math.min(Math.abs(turn), rate * dt);
      a.heading = wrap(a.heading + Math.sign(turn) * by);
      if (this.kind(a, a.at) !== PLACE.perch) {
        // small steps round its middle
        a.walk = toward(a.walk, 0.45, dt / 0.25);
        a.phase = (a.phase + (by * 0.5 * a.shape.stride) / Math.max(a.shape.stride, 0.05)) % 1;
      }
      a.stale = true;
      this.lay(a);
      return;
    }
    if (!this.free(a, a.at, n)) {
      // somebody is in the way: waits a little, then thinks of something else
      a.left -= dt;
      if (a.left < -4 - 5 * a.phase) {
        // round it, if there is a way
        const round = this.path(a, a.route.at(-1)!, n);
        if (round.length && round.length < 9 && this.free(a, a.at, round[0]!)) {
          a.route = round;
          a.left = 0;
          return;
        }
        a.route.length = 0;
        a.aim = Next.Stay;
        a.doing = 'stands';
        a.left = 2 + 5 * this.rng.next();
      }
      return;
    }
    a.left = 0;
    a.to = n;
    a.route.shift();
    a.s = 0;
    a.len = len;
    const [ka, kb] = [this.kind(a, a.at), this.kind(a, n)];
    const high = ka === PLACE.perch || kb === PLACE.perch;
    a.doing = FLIES.has(a.row.form) && high && len > 0.9 ? 'flies' : ka === PLACE.water && kb === PLACE.water ? 'swims' : 'walks'; // prettier-ignore
  }

  private walkOn(a: Animal, dt: number): void {
    const p = this.g(a).p;
    const [ka, kb] = [this.kind(a, a.at), this.kind(a, a.to)];
    const [ax, az, bx, bz] = [p[4 * a.at]!, p[4 * a.at + 1]!, p[4 * a.to]!, p[4 * a.to + 1]!];
    const form = a.row.form;
    const H = a.row.H * a.scale;
    const water = ka === PLACE.water && kb === PLACE.water;
    let v =
      a.doing === 'flies' ? flyPace(H) : water ? swimPace(form, H) : pace(form, H) * (a.young ? 1.35 : 1);
    if ((ka === PLACE.perch || kb === PLACE.perch) && a.doing !== 'flies') v *= 0.6; // climbs
    // it goes on without a halt when the next stretch is nearly straight and free
    const next = a.route[0];
    let on = false;
    if (next !== undefined && this.kind(a, a.to) !== PLACE.door) {
      // (as far as the body has really turned: over short stretches a big one lags behind)
      const then = Math.atan2(p[4 * next + 1]! - bz, p[4 * next]! - bx);
      const bend = Math.max(
        Math.abs(wrap(then - Math.atan2(bz - az, bx - ax))),
        Math.abs(wrap(then - a.heading)),
      );
      on = bend < EASY && a.doing !== 'flies';
    }
    const soft = Math.max(0.12, 0.35 * a.row.L * a.scale);
    const start = a.v > 0.6 * v ? 1 : Math.min(1, (a.s + 0.1) / soft);
    const stop = on ? 1 : Math.min(1, (a.len - a.s + 0.06) / soft);
    a.v = v * Math.max(0.12, Math.min(start, stop));
    const ds = Math.min(a.v * dt, a.len - a.s);
    a.s += ds;
    const k = a.len > 0 ? a.s / a.len : 1;
    a.x = ax + (bx - ax) * k;
    a.z = az + (bz - az) * k;
    const turn = a.len > 0.05 ? wrap(Math.atan2(bz - az, bx - ax) - a.heading) : 0;
    const rate = Math.min(2.4, 1.5 / Math.sqrt(a.row.L * a.scale + 0.15));
    a.heading = wrap(a.heading + Math.sign(turn) * Math.min(Math.abs(turn), rate * dt));
    a.walk = toward(a.walk, water ? 0.35 : a.doing === 'flies' ? 0 : stop < 0.5 ? 0.5 : 1, dt / 0.3);
    a.phase = (a.phase + (ds * 0.62) / Math.max(0.03, a.shape.stride * a.scale)) % 1;
    this.lay(a);
    if (a.s < a.len - 1e-4) return;
    if (kb === PLACE.door) return; // goes in: step() takes it away
    a.at = a.to;
    a.to = -1;
    if (a.route.length && on && this.free(a, a.at, a.route[0]!)) {
      a.to = a.route.shift()!;
      a.s = 0;
      a.len = Math.hypot(p[4 * a.to]! - a.x, p[4 * a.to + 1]! - a.z);
      const kn = this.kind(a, a.to);
      a.doing = kb === PLACE.water && kn === PLACE.water ? 'swims' : 'walks';
    } else if (!a.route.length) {
      a.aim = Next.Stay;
      a.doing = 'stands';
      a.left = 0;
    }
  }

  /** A place on land that a keeper can walk to straight from a gate, with no animal on the way; or null. */
  spotFrom(x: number, z: number, most: number): [number, number] | null {
    let best: [number, number] | null = null;
    let far = 2;
    for (const g of this.e.animals)
      for (let i = 0; i < g.p.length; i += 4) {
        const [px, pz] = [g.p[i]!, g.p[i + 1]!];
        const d = Math.hypot(px - x, pz - z);
        if (g.p[i + 2] !== PLACE.land || d > most || d < far) continue;
        const free = this.animals.every((b) => {
          if (b.inside) return true;
          const q = this.g(b).p;
          const end = b.to < 0 ? b.at : b.to;
          return (
            apart(x, z, px, pz, q[4 * b.at]!, q[4 * b.at + 1]!, q[4 * end]!, q[4 * end + 1]!) >
            round(b) + GUEST_R
          );
        });
        const clear = this.clear(x, z, px, pz);
        if (free && clear) [far, best] = [d, [px, pz]];
      }
    return best;
  }

  /** Whether a straight line on the ground meets no pool and no thing that stands there. */
  private clear(ax: number, az: number, bx: number, bz: number): boolean {
    const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.5);
    for (let i = 1; i <= n; i++) {
      const [x, z] = [ax + ((bx - ax) * i) / n, az + ((bz - az) * i) / n];
      if (i > 2 && !inRing(this.e.ring, x, z)) return false;
      if (this.pools.some((p) => inRing(p.rings[0]!, x, z)) || this.e.holes.some((h) => inRing(h[2][0]!, x, z))) return false; // prettier-ignore
      for (const p of this.e.props) if (Math.hypot(p[1] - x, p[2] - z) < (p[0] === 'trunk' ? 0.5 : 0.6) * p[4] + 0.35) return false; // prettier-ignore
    }
    return true;
  }

  /** The water that is over the ground here, or NaN. */
  waterAt(x: number, z: number): number {
    for (const p of this.pools) {
      if (!inRing(p.rings[0]!, x, z)) continue;
      let island = false;
      for (let i = 1; i < p.rings.length; i++) island ||= inRing(p.rings[i]!, x, z);
      if (!island) return p.level;
    }
    return NaN;
  }

  /** Puts it on the ground, on its perch, in the air or in the water. */
  lay(a: Animal): void {
    const p = this.g(a).p;
    const [cos, sin] = [Math.cos(a.heading), Math.sin(a.heading)];
    const form = a.row.form;
    const end = a.to < 0 ? a.at : a.to;
    const k = a.to < 0 || a.len <= 0 ? 0 : a.s / a.len;
    const wetA = this.kind(a, a.at) === PLACE.water;
    const wetB = this.kind(a, end) === PLACE.water;
    const g = this.ground(a.x, a.z);
    if (Number.isNaN(g)) return;
    a.stale = false;
    // the shore is where the pool begins, not half way between the places
    const pool = this.waterAt(a.x, a.z);
    const wet = Number.isNaN(pool) ? (wetA && wetB ? 1 : wetA ? 1 - k : wetB ? k : 0) : 1;
    const high = p[4 * a.at + 3]! * (1 - k) + p[4 * end + 3]! * k;
    let y = g;
    let pitch = 0;
    if (wet < 1 && high < 0.05) {
      const [f, h] = [a.shape.front * a.scale, a.shape.hind * a.scale];
      const [gf, gh] = [this.ground(a.x + f * cos, a.z + f * sin), this.ground(a.x + h * cos, a.z + h * sin)];
      if (f - h > 0.2 && gf === gf && gh === gh) {
        pitch = Math.max(-0.6, Math.min(0.6, Math.atan2(gf - gh, f - h)));
        y = gh + ((gf - gh) * -h) / (f - h);
      }
    }
    if (wet > 0) {
      const H = a.row.H * a.scale;
      const draft = WADES.has(form) ? 0.36 * H : (a.shape.belly * a.scale) + (DRAFT[form] ?? 0.55) * (H - a.shape.belly * a.scale); // prettier-ignore
      const level = Number.isNaN(pool) ? g : pool;
      y += (level - draft - y) * wet * wet * (3 - 2 * wet);
      pitch *= 1 - wet;
    }
    y += high;
    if (a.doing === 'flies') y += Math.sin(Math.PI * k) * Math.min(1.2, 0.12 * a.len);
    if (a.shape.gait === 1 && a.walk > 0) {
      const u = a.phase % 1;
      if (u > 0.62) y += Math.sin((Math.PI * (u - 0.62)) / 0.38) * 0.16 * a.row.H * a.scale * a.walk;
    }
    // over the edge of a pool it slides in and climbs out, it does not jump
    const jump = pool === pool && !wetA !== !wetB;
    a.y = jump && a.y === a.y ? toward(a.y, y, 0.05 + 0.02 * a.row.H) : y;
    a.pitch += (pitch - a.pitch) * 0.2;
  }
}
