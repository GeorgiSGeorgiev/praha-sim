// Sitting down (user 2026-12-28): on benches, at the sides of wide stairs (the young), on the grass of the big parks
// on a warm dry day. One person a place (seat-places.ts). Who comes to a free one walks to its front, round a bench if
// need be, turns, sits down, stays a while, gets up and goes on. In the rain, the cold and the dark fewer sit down, and
// who sits gets up sooner (index.ts WET_BENCH); picnics end with the rain and the light.
import { SPOT, type PedData } from '../data/peds';
import { FLAG_DRAPE, FLAG_ON_GROUND, FLAG_SOURCE, POSE_SHIFT } from '../protocol';
import { linkPoint, NEAR_LEN, type Links } from '../traffic/links';
import type { SimWorld } from '../world';
import { ARCH, POSE } from './archetypes';
import { SEAT, type SeatGroup } from './seat-places';
import type { Solids } from './solids';
import type { Walkers } from './walkers';
import { put, turnBy, walk, wrap } from './walking';

/** A bench farther than this from its walkway is nobody's (m). */
const REACH_M = 16;
const GRASS_M = 30;
/** Picnics: from May to September, between these hours, and only when it is as nice as this (weather `seating`). */
const PICNIC_MONTHS: readonly number[] = [5, 6, 7, 8, 9];
const PICNIC_H: readonly [number, number] = [11, 20.5];
const PICNIC_DRY = 0.95;
/** One stays so much longer there than on a bench; and goes so many times sooner when it is over. */
const PICNIC_LONG = 2.2;
const PICNIC_ENDS = 12;
/** Who sits down on stairs, and how many of them (0–1). */
const STAIR_SHARE = 0.4;

/** Where one turns round before sitting down: so far before the seat's middle (m); the feet stay at FEET_M. */
const FRONT_M = 0.68;
const FEET_M = 0.37;
const STAIR_FEET_M = 0.5;
/** Beside the end of a bench one walks round it (m). */
const ROUND_M = 0.75;
const NEAR_M = 0.14;
/** Sitting down, and getting up (s). */
const DOWN_S = 1.5;
/** Who has not got there by then goes on (s). */
const TRY_S = 40;
const TURN = 2.6;
/** The share of those who appear beside a free place already sitting. */
const SITS_THERE = 0.3;
/** How likely somebody sits down by the month (January first), and by the hour (estimates). */
const MONTH = [0.2, 0.25, 0.5, 0.8, 1, 1, 1, 1, 0.9, 0.7, 0.35, 0.25];
const hourly = (h: number): number => (h < 6 ? 0.12 : h < 9 ? 0.5 : h < 21 ? 1 : h < 23 ? 0.6 : 0.3);

const GOING = 1;
const TURNING = 2;
const DOWN = 3;
const SITTING = 4;
const UP = 5;

export class Seats {
  readonly n: number;
  /** Per place: where one sits, the way one looks, half the bench's length and the place's own shift along it. */
  readonly x: Float32Array;
  readonly z: Float32Array;
  readonly a: Float32Array;
  private readonly half: Float32Array;
  private readonly shift: Float32Array;
  /** Height of the feet where that is not the ground's (stairs), else NaN; and SEAT of the place. */
  private readonly y: Float32Array;
  private readonly kind: Uint8Array;
  /** 1 + the person on it, or on the way to it. */
  readonly by: Int32Array;
  /** The first place of the bench at spot s (-1 none), and how many it has. */
  private readonly first: Int32Array;
  private readonly many: Uint8Array;
  /** The benches beside each walkway edge. */
  private readonly on = new Map<number, number[]>();
  /** Per person: 1 + their place, what they are doing about it, for how long, and how long they mean to stay (s). */
  readonly of: Int32Array;
  readonly stage: Uint8Array;
  private readonly t: Float32Array;
  private readonly stay: Float32Array;
  /** The mood of the season and the hour (0–1). */
  private mood = 1;
  private picnics = true;
  readonly counters = { satDown: 0, gotUp: 0, gaveUpSeat: 0 };
  private readonly pt = new Float64Array(NEAR_LEN);

  constructor(
    groups: readonly SeatGroup[],
    private readonly d: PedData,
    private readonly L: Links,
    cap: number,
    /** Height of the tread of a staircase at (x, z). */
    private readonly tread: (x: number, z: number) => number = () => NaN,
  ) {
    const S = d.spotKind.length;
    const at = new Map<string, number>();
    for (let s = 0; s < S; s++) if (d.spotKind[s] === SPOT.bench) at.set(key(d.spotX[s]!, d.spotZ[s]!), s);
    this.first = new Int32Array(S).fill(-1);
    this.many = new Uint8Array(S);
    const rows: number[][] = [];
    // (in the order of the spots, which stays when streets are added: sim/region/)
    const bench = new Map<number, SeatGroup>();
    for (const g of groups) {
      const s = at.get(key(g.x, g.z));
      if (s !== undefined && !bench.has(s)) bench.set(s, g);
    }
    for (const [s, g] of [...bench].sort((p, q) => p[0] - q[0])) {
      if (this.away(s) > (g.kind === SEAT.picnic ? GRASS_M : REACH_M)) continue;
      this.first[s] = rows.length;
      this.many[s] = g.places.length;
      const e = d.spotEdge[s]!;
      this.on.set(e, [...(this.on.get(e) ?? []), s]);
      for (const p of g.places) rows.push([...p, g.kind]);
    }
    this.n = rows.length;
    const col = (c: number): Float32Array => Float32Array.from(rows, (r) => r[c]!);
    [this.x, this.z, this.a, this.half, this.shift, this.y] = [
      col(0),
      col(1),
      col(2),
      col(3),
      col(4),
      col(5),
    ];
    this.kind = Uint8Array.from(rows, (r) => r[6]!);
    this.by = new Int32Array(this.n);
    this.of = new Int32Array(cap);
    this.stage = new Uint8Array(cap);
    this.t = new Float32Array(cap);
    this.stay = new Float32Array(cap);
  }

  /** How far spot s is from its walkway (m). */
  private away(s: number): number {
    const { d, L, pt } = this;
    linkPoint(d.net, L, 2 * d.spotEdge[s]!, d.spotS[s]!, 0, 0, pt);
    return Math.hypot(pt[0]! - d.spotX[s]!, pt[2]! - d.spotZ[s]!) - d.side[d.spotEdge[s]!]!;
  }

  setTime(month: number, hour: number): void {
    this.mood = MONTH[(month + 11) % 12]! * hourly(hour);
    this.picnics = PICNIC_MONTHS.includes(month) && hour >= PICNIC_H[0] && hour < PICNIC_H[1];
  }

  /** Spot s is a bench with a place free. */
  free(s: number): boolean {
    const f = this.first[s]!;
    for (let k = 0; f >= 0 && k < this.many[s]!; k++) if (!this.by[f + k]) return true;
    return false;
  }

  /** Who sits at the picnic of spot s (the first of them), or -1. */
  private host(s: number): number {
    const f = this.first[s]!;
    for (let k = 0; k < this.many[s]!; k++) if (this.by[f + k]) return this.by[f + k]! - 1;
    return -1;
  }

  /**
   * Person i, at the walkway beside the bench of spot s, goes to a free place of it for `stay` seconds.
   * Nobody picnics alone: whoever passes only joins one that is on, and `begins` starts one (settle).
   */
  take(w: SimWorld, P: Walkers, i: number, s: number, stay: number, begins = false): boolean {
    const a = P.arch[i]!;
    if (a === ARCH.jogger || a === ARCH.cyclist || a === ARCH.police || a === ARCH.busker) return false;
    const f = this.first[s]!;
    if (f < 0) return false;
    const kind = this.kind[f]!;
    if (kind === SEAT.picnic) {
      // (a pram would stand on the blanket)
      if (a === ARCH.pram) return false;
      if (!this.picnics || w.weather.seating < PICNIC_DRY || a === ARCH.homeless || a === ARCH.drunk)
        return false;
      // (they came together and go together)
      const h = this.host(s);
      if (h < 0 && !begins) return false;
      stay = h < 0 ? stay * PICNIC_LONG : this.stage[h] === SITTING ? P.timer[h]! : this.stay[h]!;
    } else if (a !== ARCH.homeless && w.rng.next() > this.mood * Math.min(1, w.weather.seating)) return false;
    if (kind === SEAT.stair && !((a === ARCH.student || a === ARCH.tourist) && w.rng.next() < STAIR_SHARE))
      return false;
    const k = this.many[s]!;
    for (let p = f; p < f + k; p++) {
      if (this.by[p]) continue;
      this.by[p] = i + 1;
      this.of[i] = p + 1;
      this.stage[i] = GOING;
      this.t[i] = 0;
      this.stay[i] = stay;
      P.timer[i] = 1e7;
      P.next[i] = -1;
      return true;
    }
    return false;
  }

  /** Person i, just come into the scene on edge e, may be sitting there already: the picnic they began, or -1. */
  settle(w: SimWorld, P: Walkers, i: number, e: number): number {
    const spots = this.on.get(e);
    if (!spots || w.rng.next() > SITS_THERE) return -1;
    const s = spots[Math.floor(w.rng.next() * spots.length)]!;
    return this.settleAt(w, P, i, s) && this.kind[this.first[s]!] === SEAT.picnic ? s : -1;
  }

  /** Person i sits at spot s, if there is room. */
  settleAt(w: SimWorld, P: Walkers, i: number, s: number): boolean {
    if (!this.free(s) || !this.take(w, P, i, s, 40 + 260 * w.rng.next(), true)) return false;
    const p = this.of[i]! - 1;
    if (!w.window.hidden(this.x[p]!, this.z[p]!) && !(w.agents.flags[P.slot[i]!]! & FLAG_SOURCE)) {
      this.leave(i);
      P.timer[i] = 0;
      return false;
    }
    this.sit(P, i, p);
    P.s[i] = this.d.spotS[s]!;
    if (P.link[i]! & 1) P.s[i] = this.L.length[P.link[i]!]! - P.s[i]!;
    return true;
  }

  private sit(P: Walkers, i: number, p: number): void {
    P.dispX[i] = this.x[p]!;
    P.dispZ[i] = this.z[p]!;
    P.dispH[i] = this.a[p]!;
    P.placed[i] = 1;
    P.goes[i] = 0;
    P.pose[i] = POSE.sit;
    P.timer[i] = this.stay[i]!;
    this.stage[i] = SITTING;
  }

  /** Person i is gone, or goes on: their place is free again. */
  leave(i: number): void {
    const p = this.of[i]! - 1;
    if (p < 0) return;
    if (this.by[p] === i + 1) this.by[p] = 0;
    this.of[i] = 0;
    this.stage[i] = 0;
  }

  /** Their time is up, or it rains: person i gets up. True while they are still at it. */
  rise(P: Walkers, i: number): boolean {
    if (!this.of[i]) return false;
    if (this.stage[i] === SITTING) {
      this.stage[i] = UP;
      this.t[i] = 0;
      P.pose[i] = POSE.walk;
      P.timer[i] = 1e7;
      this.counters.gotUp++;
      return true;
    }
    this.leave(i); // (called away before they sat)
    return false;
  }

  /** Where person i is this tick, in place of their walkway (placing.ts); false: they go on along it. */
  place(w: SimWorld, P: Walkers, i: number, dt: number, half: boolean, solids: Solids | null): boolean {
    const p = this.of[i]! - 1;
    if (p < 0) return false;
    const { pt } = this;
    const a = this.a[p]!;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const [x, z] = [this.x[p]!, this.z[p]!];
    const kind = this.kind[p]!;
    const feet = kind === SEAT.stair ? STAIR_FEET_M : FEET_M;
    this.t[i] = this.t[i]! + dt;
    let pose: number = POSE.stand;
    const st = this.stage[i]!;
    if (half && st < SITTING) this.sit(P, i, p);
    else if (half && st === UP) return this.done(P, i);
    else if (st === GOING) {
      if (this.t[i]! > TRY_S) {
        this.counters.gaveUpSeat++;
        return this.done(P, i);
      }
      // from behind: round the nearer end first
      const u = (P.dispX[i]! - x) * c + (P.dispZ[i]! - z) * s;
      const v = -(P.dispX[i]! - x) * s + (P.dispZ[i]! - z) * c + this.shift[p]!;
      const end = this.half[p]! + ROUND_M;
      const behind = kind === SEAT.bench && u < 0.35 && Math.abs(v) < end + 0.6;
      const side = v < 0 ? -1 : 1;
      const [tu, tv] = !behind
        ? [FRONT_M, 0]
        : [Math.abs(v) < end - 0.3 ? Math.min(u, -FRONT_M) : FRONT_M, side * end - this.shift[p]!];
      pt[0] = x + tu * c - tv * s;
      pt[1] = NaN;
      pt[2] = z + tu * s + tv * c;
      pt[3] = a;
      if (!P.placed[i]) put(P, i, pt, false);
      walk(P, i, pt, dt, solids, NaN, true);
      if (!behind && P.lag[i]! < NEAR_M) this.next(i, TURNING);
      pose = P.goes[i] ? POSE.walk : POSE.stand;
    } else if (st === TURNING) {
      turnBy(P, i, wrap(a - P.dispH[i]!), TURN, dt);
      if (Math.abs(wrap(a - P.dispH[i]!)) < 0.05) this.next(i, DOWN);
    } else if (st === DOWN || st === UP) {
      const f = Math.min(1, this.t[i]! / DOWN_S);
      const g = st === DOWN ? f : 1 - f;
      // a small step back to the bench, then down onto it: the feet stay
      const out = g < 0.35 ? FRONT_M + (feet - FRONT_M) * (g / 0.35) : feet * (1 - (g - 0.35) / 0.65);
      P.dispX[i] = x + c * out;
      P.dispZ[i] = z + s * out;
      P.dispH[i] = a;
      pose = g > 0.4 ? POSE.sit : POSE.stand;
      if (f >= 1) {
        if (st === UP) return this.done(P, i);
        this.sit(P, i, p);
        this.counters.satDown++;
      }
    } else {
      if (kind === SEAT.picnic && (!this.picnics || w.weather.seating < PICNIC_DRY))
        P.timer[i] = P.timer[i]! - PICNIC_ENDS * dt;
      if (P.timer[i]! <= 0) this.rise(P, i);
    }
    if (this.stage[i] === SITTING) pose = POSE.sit;
    const slot = P.slot[i]!;
    P.settled[i] = 0;
    P.slowT[i] = 0;
    P.velX[i] = P.velZ[i] = 0;
    // (on their way over a stair: on its treads)
    const way = kind === SEAT.stair && st <= TURNING ? this.tread(P.dispX[i]!, P.dispZ[i]!) : NaN;
    const y = way === way ? way : this.y[p]!;
    const low = kind !== SEAT.bench && pose === POSE.sit ? FLAG_ON_GROUND : 0;
    w.agents.set(slot, P.dispX[i]!, y === y ? y : 0, P.dispZ[i]!, P.dispH[i]!);
    w.agents.flags[slot] =
      (w.agents.flags[slot]! & FLAG_SOURCE) | (y === y ? 0 : FLAG_DRAPE) | low | (pose << POSE_SHIFT);
    const unseen = w.window.hidden(P.dispX[i]!, P.dispZ[i]!) ? 1 : 0;
    P.far[i] = unseen;
    return true;
  }

  private next(i: number, stage: number): void {
    this.stage[i] = stage;
    this.t[i] = 0;
  }

  private done(P: Walkers, i: number): boolean {
    this.leave(i);
    P.pose[i] = POSE.walk;
    P.timer[i] = 1e-3; // (the next step finds them a new goal)
    P.latOf[i] = 0;
    P.dev[i] = P.sepX[i] = P.sepZ[i] = 0;
    return false;
  }

  /** How many sit now (tools). */
  get sitting(): number {
    let k = 0;
    for (let i = 0; i < this.stage.length; i++) if (this.stage[i] === SITTING) k++;
    return k;
  }
}

const key = (x: number, z: number): string => `${Math.round(x * 100)},${Math.round(z * 100)}`;
