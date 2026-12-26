// Which tram or bus may use which piece of track (M9 round 1, traffic step 2). A tram cannot reverse or steer, so whatever
// it cannot share with another tram (track-conflicts.ts) is settled before it enters: it is granted its way only up to
// a place where it can stand without blocking anybody's way, with everything up to there free, and it stops
// before that until it is. What it was granted is its own until its tail has left. A tram ahead on the same track counts as
// standing where its tail will be at the end of its own grant, so nobody is let into a crossing without room beyond it.
import type { TransitData } from '../data/transit';
import { BLOCK_M, NO_METRE, TrackConflicts, type Body } from './track-conflicts';

/** Trams this far apart have nothing to settle (m), and how far ahead another's way counts as wanted (m). */
const NEAR_M = 260;
const WANTED_M = 130;
/** The way is asked for this far beyond what braking needs (m), and looked at most this far for a place to stand (m). */
const EARLY_M = 14;
const LOOK_M = 220;
/** Room kept to the tail of the tram ahead (m): its gap (state.ts MIN_GAP_M) and rounding. */
const ROOM_M = 4;
/** Partners are looked up anew every so many ticks. */
const PARTNER_TICKS = 5;
/** ... and more way is asked for every so many, while it has enough to stop on or somebody is in the way. */
const ASK_TICKS = 3;

export class Holder {
  shape = 0;
  body!: Body;
  /** Its length over all sections, where its front is, and up to where the way is its own (m along its shape). */
  len = 0;
  at = 0;
  to = 0;
  x = 0;
  z = 0;
  near: Holder[] = [];
  nearTick = -1000;
  /** When it last asked for more, and who was in its way then. */
  askTick = -1000;
  by = -1;
  constructor(
    readonly key: number,
    /** A tram; a bus settles its way with trams only (it can go round another bus). */
    readonly tram: boolean,
  ) {}
}

export class TrackRights {
  readonly geo: TrackConflicts;
  readonly held = new Map<number, Holder>();
  /** The trip in the way at the last refusal, or -1. */
  by = -1;
  /** Refusals (stats). */
  refused = 0;
  private readonly taken = new Int32Array(LOOK_M + 1);
  private readonly wanted = new Uint8Array(LOOK_M + 1);

  constructor(private readonly d: TransitData) {
    this.geo = new TrackConflicts(d);
  }

  forget(key: number): void {
    this.held.delete(key);
  }

  /** Trips `a` and `b` settle their ways here. */
  settles(a: number, b: number): boolean {
    const [p, q] = [this.held.get(a), this.held.get(b)];
    return p !== undefined && q !== undefined && (p.tram || q.tram);
  }

  /** Trip `key` has moved: its front is at `at`. */
  moved(key: number, at: number, x: number, z: number): void {
    const h = this.held.get(key);
    if (!h) return;
    h.at = at;
    h.x = x;
    h.z = z;
    if (h.to < at) h.to = at;
  }

  /** Trip `key` gets its vehicle with its front at `at`; false when it would stand in the way of another. */
  enter(
    key: number,
    shape: number,
    body: Body,
    len: number,
    at: number,
    x: number,
    z: number,
    tick: number,
    tram = true,
  ): boolean {
    const h = new Holder(key, tram);
    h.shape = shape;
    h.body = body;
    h.len = len;
    h.at = h.to = at;
    h.x = x;
    h.z = z;
    this.partners(h, tick);
    const from = Math.floor(at - len);
    this.scan(h, from, Math.ceil(len) + 1, true);
    for (let k = 0; k <= Math.min(LOOK_M, Math.ceil(len) + 1); k++)
      if (this.taken[k]! >= 0 || this.wanted[k]) return false;
    this.held.set(key, h);
    return true;
  }

  private partners(h: Holder, tick: number): void {
    if (tick - h.nearTick < PARTNER_TICKS) return;
    h.nearTick = tick;
    h.near.length = 0;
    for (const o of this.held.values())
      if (
        (o.tram || h.tram) &&
        o.key !== h.key &&
        Math.abs(o.x - h.x) < NEAR_M &&
        Math.abs(o.z - h.z) < NEAR_M
      )
        h.near.push(o);
  }

  /**
   * How far (m along its shape) trip `key` may go; it needs `need` m from its front to stop. Everything up to there
   * stays its own.
   */
  reach(key: number, need: number, tick: number): number {
    const h = this.held.get(key);
    if (!h) return Infinity;
    this.by = -1;
    const want = Math.min(need + EARLY_M, LOOK_M - 60);
    if (h.to >= h.at + want) return h.to;
    const ago = tick - h.askTick;
    if (ago > 0 && ago < ASK_TICKS && (h.by >= 0 || h.to >= h.at + need)) {
      this.by = h.by;
      return h.to;
    }
    h.askTick = tick;
    this.partners(h, tick);
    const from = Math.floor(h.to) + 1;
    const body = Math.ceil(h.len);
    // (as far as it usually takes first; all the way only where the next place to stand lies further on)
    const near = Math.ceil(h.at + want) - from + body + 1;
    let ok = this.place(h, from, near, want);
    if (ok < h.at + want && this.by < 0 && near < LOOK_M) ok = this.place(h, from, LOOK_M, want);
    if (ok > h.to) h.to = ok;
    h.by = this.by;
    if (h.to < h.at + need) this.refused++;
    return h.to;
  }

  /**
   * The farthest place within n metres from `from` up to which all is free and where h's body stands in nobody's way;
   * the first one that is far enough.
   */
  private place(h: Holder, from: number, n: number, want: number): number {
    n = Math.min(n, LOOK_M);
    this.scan(h, from, n);
    let ok = h.to;
    const body = Math.ceil(h.len);
    let last = -Infinity; // the last metre somebody else wants
    for (let k = 0; k <= n; k++) {
      if (this.taken[k]! >= 0) {
        this.by = this.taken[k]!;
        break;
      }
      if (this.wanted[k]) last = k;
      else if (k - last > body) {
        ok = from + k;
        if (ok >= h.at + want) break;
      }
    }
    return ok;
  }

  /** The way (m) to the tail of the nearest vehicle ahead on trip `key`'s own track, up to `look` (`by`: whose); Infinity: none. */
  leader(key: number, look: number, tick: number): number {
    const h = this.held.get(key);
    this.by = -1;
    if (!h) return Infinity;
    this.partners(h, tick);
    const from = Math.floor(h.at);
    const b1 = Math.floor((h.at + look) / BLOCK_M);
    let best = look;
    for (const o of h.near) {
      if (this.held.get(o.key) !== o) continue;
      if (Math.hypot(o.x - h.x, o.z - h.z) > look + o.len + BLOCK_M) continue;
      const tail = o.at - o.len;
      const q1 = Math.floor(o.at / BLOCK_M);
      for (let b = Math.floor(from / BLOCK_M); b <= b1; b++)
        for (let q = Math.max(0, Math.floor(tail / BLOCK_M)); q <= q1; q++) {
          const t = this.geo.touch(h.shape, h.body, b, o.shape, o.body, q);
          if (!t) continue;
          for (let m = 0; m < BLOCK_M; m++) {
            const s = t.same[m]!;
            const at = q * BLOCK_M + s;
            if (s === NO_METRE || at < tail || at > o.at) continue;
            const gap = b * BLOCK_M + m - h.at + Math.min(0, tail - at + 1);
            // (its front, not its tail, behind this one's front: this one is the one ahead)
            if (gap >= best || o.at - at + b * BLOCK_M + m <= h.at) continue;
            best = Math.max(0, gap);
            this.by = o.key;
          }
        }
    }
    return this.by >= 0 ? best : Infinity;
  }

  /** Marks the metres from..from+n of h's shape: taken by a tram (its key), or on the way of one nearby. */
  private scan(h: Holder, from: number, n: number, entering = false): void {
    const { taken, wanted, geo } = this;
    taken.fill(-1);
    wanted.fill(0);
    n = Math.min(n, LOOK_M);
    const b0 = Math.max(0, Math.floor(from / BLOCK_M));
    const b1 = Math.floor((from + n) / BLOCK_M);
    for (const o of h.near) {
      if (this.held.get(o.key) !== o) continue;
      const tail = o.at - o.len;
      const q0 = Math.max(0, Math.floor(tail / BLOCK_M));
      const q1 = Math.floor((o.to + WANTED_M) / BLOCK_M);
      // where its tail will be at the end of its grant
      // (one put down there is no follower: it may not stand anywhere on what another was granted)
      const stands = entering ? tail - ROOM_M : o.to - o.len - ROOM_M;
      for (let b = b0; b <= b1; b++) {
        const w = geo.where(h.shape, h.body, b);
        if (Math.hypot(w.mx - o.x, w.mz - o.z) > NEAR_M + 120) continue;
        for (let q = q0; q <= q1; q++) {
          const t = geo.touch(h.shape, h.body, b, o.shape, o.body, q);
          if (!t) continue;
          for (let m = 0; m < BLOCK_M; m++) {
            const k = b * BLOCK_M + m - from;
            if (k < 0 || k > n) continue;
            const s = t.same[m]!;
            if (s !== NO_METRE) {
              const at = q * BLOCK_M + s;
              if (at >= stands && at <= o.to && at > tail - ROOM_M) taken[k] = o.key;
              continue;
            }
            if (t.lo[m] === NO_METRE) continue;
            const [lo, hi] = [q * BLOCK_M + t.lo[m]!, q * BLOCK_M + t.hi[m]!];
            if (hi < tail || lo > o.to + WANTED_M) continue;
            if (lo <= o.to) taken[k] = o.key;
            else wanted[k] = 1;
          }
        }
      }
    }
  }
}
