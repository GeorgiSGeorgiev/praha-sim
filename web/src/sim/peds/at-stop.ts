// People at the stops of trams and buses (M9 part 4): whoever goes to one waits by its post until a vehicle
// stands there, walks to its side and gets in; and people get out of it. Before, they left at the walkway beside
// the stop as if through a door. Which vehicle stands at which stop: transit/street.ts.
import { FLAG_SOURCE } from '../protocol';
import { SPOT, type PedData } from '../data/peds';
import { linkPoint, NEAR_LEN, type Links } from '../traffic/links';
import type { SimWorld } from '../world';
import { sampleArch } from './archetypes';
import type { Walkers } from './walkers';

const NO = 0;
const WAITS = 1;
const BOARDS = 2;
const LEAVES = 3;

/** They spread along the platform by this much before and behind the post (m), and stand this near its line. */
const ALONG_M = 5;
const NEAR_POST_M = 0.9;
/** Nobody stands further from the walkway than this (m). */
const ASIDE_MAX_M = 4;
/** Longest wait (s): then they walk on. */
const WAIT_MAX_S = 420;
/** On the way to the door (s), and the gap they keep from the side of the vehicle (m). */
const BOARD_S = 3;
const DOOR_GAP_M = 0.45;
/** A vehicle's stop and the spot of the people are the same place within this (m). */
const SAME_M = 14;
/** Looked at every this many ticks. */
const EVERY = 5;
/** At most this many get out at once (estimate). */
const OUT_MAX = 3;
/** Half the width of a tram or a bus (m). */
const HALF_M = 1.25;

export interface StopHost {
  P: Walkers | null;
  data: PedData | null;
  links: Links | null;
  leave(w: SimWorld, i: number): void;
  spawnAt(w: SimWorld, l: number, s: number, sign: number, off: number, flags: number, a: number): number;
  nextGoal(w: SimWorld, i: number): void;
}

export class AtStop {
  private readonly state: Uint8Array;
  private readonly lat: Float32Array;
  private readonly since: Float32Array;
  private readonly spot: Int32Array;
  /** The stop spots. */
  private readonly stops: number[] = [];
  /** Per agent slot: the tick its vehicle last stood at a stop (people get out once). */
  private readonly stood = new Map<number, number>();
  private readonly pt = new Float64Array(NEAR_LEN);
  readonly counters = { waited: 0, boarded: 0, gotOut: 0 };

  constructor(
    private readonly d: PedData,
    private readonly L: Links,
    cap: number,
  ) {
    this.state = new Uint8Array(cap);
    this.lat = new Float32Array(cap);
    this.since = new Float32Array(cap);
    this.spot = new Int32Array(cap);
    for (let k = 0; k < d.spotKind.length; k++) if (d.spotKind[k] === SPOT.stop) this.stops.push(k);
  }

  /** Person i is on their way to stop `spot`: they stand a little before or behind the post, not all on one point. */
  along(i: number, spot: number, r: number): number {
    const len = this.L.length[2 * this.d.spotEdge[spot]!]!;
    const s = this.d.spotS[spot]! + (r * 2 - 1) * ALONG_M;
    this.state[i] = NO;
    return Math.max(0, Math.min(len, s));
  }

  /** Person i has come to stop `spot` on link l and waits; `free(x, z)`: one may stand there. */
  arrive(
    P: Walkers,
    i: number,
    l: number,
    spot: number,
    r: number,
    t: number,
    free: (x: number, z: number) => boolean,
  ): void {
    const d = this.d;
    const e = l >> 1;
    const mid = d.side[e]! * P.sign[i]!;
    const reach = d.width[e]! / 2 + ASIDE_MAX_M;
    const post = this.across(l, P.s[i]!, d.spotX[spot]!, d.spotZ[spot]!);
    let to = Math.max(mid - reach, Math.min(mid + reach, post - Math.sign(post - mid) * NEAR_POST_M * r));
    // (a post on the far side of the road, or a wall between: at the walkway itself)
    for (let k = 0; k < 4; k++) {
      linkPoint(d.net, this.L, l, P.s[i]!, to, 0, this.pt);
      if (free(this.pt[0]!, this.pt[2]!)) break;
      to = k === 3 ? mid + P.off[i]! * d.width[e]! : to + (mid - to) * 0.4;
    }
    this.state[i] = WAITS;
    this.lat[i] = to;
    this.since[i] = t;
    this.spot[i] = spot;
    this.counters.waited++;
  }

  /** How far right of link l, s metres along it, (x, z) lies. */
  private across(l: number, s: number, x: number, z: number): number {
    linkPoint(this.d.net, this.L, l, s, 0, 0, this.pt);
    const h = this.pt[3]!;
    return (z - this.pt[2]!) * Math.cos(h) - (x - this.pt[0]!) * Math.sin(h);
  }

  /** Where across their link person i stands or goes at a stop (m right of its line); NaN: at none. */
  at(i: number): number {
    return this.state[i] ? this.lat[i]! : NaN;
  }
  /** Person i waits or gets in (they do not walk on by themselves). */
  has(i: number): boolean {
    return this.state[i] === WAITS || this.state[i] === BOARDS;
  }
  /** Person i is gone, or goes on. */
  free(i: number): void {
    this.state[i] = NO;
  }

  tick(w: SimWorld, h: StopHost, hour: number, t: number): void {
    const P = h.P;
    const T = w.streetTransit;
    if (!P || w.tick % EVERY !== 0) return;
    for (let i = 0; i < P.n; i++) {
      const st = this.state[i];
      if (!st || !P.alive[i]) continue;
      if (st === LEAVES) {
        if (P.placed[i]) this.state[i] = NO;
      } else if (st === BOARDS) {
        if (t - this.since[i]! > BOARD_S) {
          this.counters.boarded++;
          this.state[i] = NO;
          h.leave(w, i);
        }
      } else if (t - this.since[i]! > WAIT_MAX_S) {
        this.state[i] = NO;
        P.timer[i] = 0.01; // (walks on)
      }
    }
    if (!T) return;
    for (let k = 0; k < T.n; k++) {
      const slot = T.slot[k]!;
      const sx = T.stopX[k]!;
      if (Number.isNaN(sx) || w.window.farOutside(sx, T.stopZ[k]!)) continue;
      const o = slot * 4;
      const p = w.agents.pos;
      const [x, z, a] = [p[o]!, p[o + 2]!, p[o + 3]!];
      const front = w.obstacles.half[slot]!;
      const spot = this.nearest(sx, T.stopZ[k]!);
      if (spot < 0) continue;
      this.board(P, spot, x, z, a, front, T.len[k]!, t);
      const last = this.stood.get(slot);
      this.stood.set(slot, w.tick);
      if (last === undefined || w.tick - last > 100) this.getOut(w, h, spot, x, z, a, front, T.len[k]!, hour);
    }
    if (this.stood.size > 600) this.stood.clear();
  }

  private nearest(x: number, z: number): number {
    let best = -1;
    let far = SAME_M;
    for (const k of this.stops) {
      const m = Math.abs(this.d.spotX[k]! - x) + Math.abs(this.d.spotZ[k]! - z);
      if (m < far) [best, far] = [k, m];
    }
    return best;
  }

  /** Who waits at `spot` beside the vehicle (its first section at x, z, heading a) goes to its side. */
  private board(
    P: Walkers,
    spot: number,
    x: number,
    z: number,
    a: number,
    front: number,
    len: number,
    t: number,
  ): void {
    const [c, s] = [Math.cos(a), Math.sin(a)];
    for (let i = 0; i < P.n; i++) {
      if (this.state[i] !== WAITS || this.spot[i] !== spot || !P.alive[i]) continue;
      const [dx, dz] = [P.dispX[i]! - x, P.dispZ[i]! - z];
      const u = dx * c + dz * s;
      const v = dz * c - dx * s;
      if (u > front || u < front - len || Math.abs(v) > 9) continue;
      const side = Math.sign(v) * (HALF_M + DOOR_GAP_M);
      this.lat[i] = this.across(P.link[i]!, P.s[i]!, x + u * c - side * s, z + u * s + side * c);
      this.state[i] = BOARDS;
      this.since[i] = t;
      P.settled[i] = 0;
    }
  }

  /** A few people get out on the platform's side. */
  private getOut(
    w: SimWorld,
    h: StopHost,
    spot: number,
    x: number,
    z: number,
    a: number,
    front: number,
    len: number,
    hour: number,
  ): void {
    const d = this.d;
    const l = 2 * d.spotEdge[spot]!;
    const n = Math.floor(w.rng.next() * (OUT_MAX + 1));
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const v = (d.spotZ[spot]! - z) * c - (d.spotX[spot]! - x) * s;
    const side = Math.sign(v) * (HALF_M + DOOR_GAP_M);
    for (let k = 0; k < n; k++) {
      const u = front - (0.1 + 0.8 * w.rng.next()) * len;
      const [px, pz] = [x + u * c - side * s, z + u * s + side * c];
      // where on the walkway beside the stop that is
      linkPoint(d.net, this.L, l, d.spotS[spot]!, 0, 0, this.pt);
      const ph = this.pt[3]!;
      const at = d.spotS[spot]! + (px - this.pt[0]!) * Math.cos(ph) + (pz - this.pt[2]!) * Math.sin(ph);
      if (at < 0 || at > this.L.length[l]!) continue;
      const lat = this.across(l, at, px, pz);
      const e = l >> 1;
      if (Math.abs(lat - Math.sign(lat || 1) * d.side[e]!) > d.width[e]! / 2 + ASIDE_MAX_M + 2) continue;
      const flags = w.window.hidden(px, pz) ? 0 : FLAG_SOURCE;
      const arch = sampleArch(hour, w.rng.next());
      const i = h.spawnAt(w, l, at, lat < 0 ? -1 : 1, w.rng.next() - 0.5, flags, arch);
      if (i < 0) return;
      h.P!.bornX[i] = px;
      h.P!.bornZ[i] = pz;
      this.state[i] = LEAVES;
      this.lat[i] = lat;
      this.counters.gotOut++;
      h.nextGoal(w, i);
    }
  }
}
