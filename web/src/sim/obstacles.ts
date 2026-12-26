// A spatial hash of every agent's position at the start of the tick, so systems can see each other:
// cars stop for trams and buses ahead and for people on the carriageway, transit vehicles queue behind
// whatever is on their track, people wait at crossings while vehicles pass. Rebuilt once per tick from
// the agent pool (allocation-free: a fixed bucket table and a next-index chain per slot).
import { isPedKind, isSignalKind, KIND, kindLook } from './kinds';
import type { AgentPool } from './agents';
import { deeper, overlap } from './obb';
import { FLAG_DRAPE, FLAG_LEAVING, FLAG_PARKED } from './protocol';

const CELL = 8; // m
const BUCKETS = 8192; // power of two
const MASK = BUCKETS - 1;
/** Levels (agents.ts LEVEL_*): surface, underground, railway. */
const LEVELS = 3;
/** Coarse grid of where transit bodies are (transitAround): cell size (m) and hash size. */
const COARSE = 32;
const COARSE_BUCKETS = 4096;
/** A vehicle's middle may lie this much farther beside a corridor than its width reaches (a lorry across it, m). */
const CORRIDOR_PAD_M = 3;
/** No transit section is longer than twice this (m; unit test). */
export const TRANSIT_HALF_MAX_M = 14;
/** Two agents with known heights this far apart are on different structures (a deck over a deck). */
const APART_DY_M = 4;
/** Headings within this cosine of each other: one line (a queue running onto or off a deck). */
const ONE_LINE_COS = 0.95;

const isPed = isPedKind;
/** Half length and width per kind (kinds.ts looks): read for every agent every tick. */
const HALF_LEN = Float32Array.from({ length: 256 }, (_, k) => kindLook(k).length / 2);
const HALF_WID = Float32Array.from({ length: 256 }, (_, k) => kindLook(k).width / 2);
/** Chain class per kind: 0 vehicles, 1 transit, 2 people. */
const CHAIN_CLS = Uint8Array.from({ length: 256 }, (_, k) => (isPed(k) ? 2 : isTransit(k) ? 1 : 0));
/** Signal heads: their poles stand on the kerb. */
const IS_SIGNAL = Uint8Array.from({ length: 256 }, (_, k) => (isSignalKind(k) ? 1 : 0));

/** True for transit kinds (bus … ferry, including section kinds 40–59). */
export function isTransit(kind: number): boolean {
  return (kind >= KIND.bus && kind <= KIND.ferry) || (kind >= 40 && kind < 60);
}

export class Obstacles {
  /**
   * Chain heads per level × class (0 vehicles, 1 transit, 2 people) × bucket: a query walks only its
   * classes on its own level (people in a tunnel meet nothing on the street above it).
   */
  private readonly head = new Int32Array(BUCKETS * 3 * LEVELS).fill(-1);
  private readonly next: Int32Array;
  /** Per slot: half length along the heading (m), from the kind's size. */
  readonly half: Float32Array;
  /** Per slot: half width (m). */
  readonly halfW: Float32Array;
  /**
   * Per slot: where it stands: 0 on the ground (draped on the terrain), 1 with a known height not high
   * over the ground (a low deck, a cutting), 2 on a high deck (AgentPool.high).
   */
  private readonly stand: Uint8Array;
  /** Per slot: 1 if in the hash this tick. */
  private readonly inGrid: Uint8Array;
  /** Per slot: the chain it is in (level × class × bucket index into `head`). */
  private readonly chainOf: Int32Array;
  /** Parked cars, off the lanes: solid to people only (parkedAt). */
  private readonly headP = new Int32Array(BUCKETS).fill(-1);
  private readonly nextP: Int32Array;
  /**
   * Coarse cells (hashed, any level) with a transit body in or next to them, stamped with the
   * generation of the rebuild that marked them: a cheap test before an exact corridor query.
   */
  private readonly coarse = new Uint32Array(COARSE_BUCKETS);
  private coarseGen = 1;

  /** Slots set to 1 are passed over by `ahead` while `veiled` (a tram's partners in track-rights.ts). */
  readonly veil: Uint8Array;
  veiled = false;

  constructor(
    capacity: number,
    private readonly pool: AgentPool,
  ) {
    this.next = new Int32Array(capacity);
    this.veil = new Uint8Array(capacity);
    this.nextP = new Int32Array(capacity);
    this.half = new Float32Array(capacity);
    this.halfW = new Float32Array(capacity);
    this.inGrid = new Uint8Array(capacity);
    this.stand = new Uint8Array(capacity);
    this.chainOf = new Int32Array(capacity);
  }

  private static bucket(cx: number, cz: number): number {
    return (Math.imul(cx, 73856093) ^ Math.imul(cz, 19349663)) & MASK;
  }

  /** Re-hash all live agents by level (parked cars are off the lanes). */
  rebuild(): void {
    const A = this.pool;
    this.head.fill(-1);
    this.headP.fill(-1);
    this.coarseGen++;
    for (let s = 0; s < A.count; s++) {
      this.inGrid[s] = 0;
      if (!A.id[s] || A.flags[s]! & FLAG_LEAVING) continue;
      if (A.flags[s]! & FLAG_PARKED) {
        const b = Obstacles.bucket(Math.floor(A.pos[s * 4]! / CELL), Math.floor(A.pos[s * 4 + 2]! / CELL));
        this.nextP[s] = this.headP[b]!;
        this.headP[b] = s;
        this.half[s] = HALF_LEN[A.kind[s]!]!;
        this.halfW[s] = HALF_WID[A.kind[s]!]!;
        continue;
      }
      const x = A.pos[s * 4]!;
      const z = A.pos[s * 4 + 2]!;
      if (x === 0 && z === 0) continue; // not placed yet
      if (IS_SIGNAL[A.kind[s]!]) continue; // a signal pole stands on the kerb
      this.link(s);
    }
  }

  private chain(s: number): number {
    const A = this.pool;
    const k = A.kind[s]!;
    const cls = CHAIN_CLS[k]!;
    const lvl = Math.min(A.level[s]!, LEVELS - 1);
    const x = A.pos[s * 4]!;
    const z = A.pos[s * 4 + 2]!;
    return (lvl * 3 + cls) * BUCKETS + Obstacles.bucket(Math.floor(x / CELL), Math.floor(z / CELL));
  }

  private link(s: number): void {
    const k = this.pool.kind[s]!;
    this.half[s] = HALF_LEN[k]!;
    this.halfW[s] = HALF_WID[k]!;
    const b = this.chain(s);
    this.next[s] = this.head[b]!;
    this.head[b] = s;
    this.chainOf[s] = b;
    this.inGrid[s] = 1;
    const A = this.pool;
    this.stand[s] = A.flags[s]! & FLAG_DRAPE ? 0 : A.high[s] ? 2 : 1;
    if (isTransit(this.pool.kind[s]!)) this.markCoarse(s);
  }

  /**
   * Mover slot m and obstacle s are on different structures, both on LEVEL_GROUND: one on a high deck
   * and the other on the ground under it, or both with heights more than APART_DY_M apart, unless
   * they head along one line (a queue running onto or off a deck: the abutment is low, but a ramp
   * may be steep). `cosD`: cosine of the angle between their headings. A car on a bridge stopped for
   * every train crossing under it (user 2026-12-17).
   */
  private apart(m: number, s: number, cosD: number): boolean {
    if (m < 0 || !this.inGrid[m]) return false;
    const a = this.stand[m]!;
    const b = this.stand[s]!;
    if (a + b === 2 && a !== b) return Math.abs(cosD) < ONE_LINE_COS;
    if (a && b && Math.abs(this.pool.pos[m * 4 + 1]! - this.pool.pos[s * 4 + 1]!) > APART_DY_M)
      return Math.abs(cosD) < ONE_LINE_COS;
    return false;
  }

  /** Marks the coarse cell of transit slot s and its 8 neighbours: every point within COARSE m of it. */
  private markCoarse(s: number): void {
    const cx = Math.floor(this.pool.pos[s * 4]! / COARSE);
    const cz = Math.floor(this.pool.pos[s * 4 + 2]! / COARSE);
    for (let dz = -1; dz <= 1; dz++)
      for (let dx = -1; dx <= 1; dx++) this.coarse[Obstacles.coarseBucket(cx + dx, cz + dz)] = this.coarseGen;
  }

  private static coarseBucket(cx: number, cz: number): number {
    return (Math.imul(cx, 73856093) ^ Math.imul(cz, 19349663)) & (COARSE_BUCKETS - 1);
  }

  /**
   * False when no transit body's middle (tram, bus, train section) is within COARSE m of (x, z), any level:
   * callers then skip an exact query for one. True means maybe (hash collisions, moved bodies).
   */
  transitAround(x: number, z: number): boolean {
    return (
      this.coarse[Obstacles.coarseBucket(Math.floor(x / COARSE), Math.floor(z / COARSE))] === this.coarseGen
    );
  }

  /**
   * Re-file slot s at its current position, mid-tick. A tram moves up to ~60 m a tick at 1×: filed
   * where it stood at the tick's start, the trams after it in the same tick did not see it where it
   * now was and drove into it (user 2026-12-09). A slot not in the grid yet (spawned this tick) is
   * added. Cheap: chains are short.
   */
  update(s: number): void {
    const A = this.pool;
    if (!A.id[s] || A.flags[s]! & (FLAG_LEAVING | FLAG_PARKED)) return;
    if (A.pos[s * 4]! === 0 && A.pos[s * 4 + 2]! === 0) return;
    if (this.inGrid[s]) {
      const b = this.chainOf[s]!;
      if (b === this.chain(s)) return;
      // unlink from its old chain
      if (this.head[b] === s) this.head[b] = this.next[s]!;
      else
        for (let p = this.head[b]!; p >= 0; p = this.next[p]!)
          if (this.next[p] === s) {
            this.next[p] = this.next[s]!;
            break;
          }
    }
    this.link(s);
  }

  /**
   * The nearest obstacle ahead of a mover at (x, z) heading h (atan2(dz, dx)) within `range` m along
   * the heading and `halfWidth` m (plus the obstacle's half width) across it. `filter` bits: 1 vehicles
   * (cars, vans, taxis, trucks), 2 transit, 4 people. `sameDir` (cos) > -2 keeps only obstacles heading
   * within that cosine of h (people always count). `skipA..skipB` are slots to ignore (the mover's own
   * sections). `lvl`: the mover's level. Returns the clear distance from (x, z) to the obstacle's near
   * end (≥ 0), or Infinity; the slot found is in `found`.
   */
  ahead(
    x: number,
    z: number,
    h: number,
    range: number,
    halfWidth: number,
    filter: number,
    sameDir: number,
    skip0: number,
    skip1: number,
    skip2: number,
    lvl = 0,
  ): number {
    const A = this.pool;
    const dx = Math.cos(h);
    const dz = Math.sin(h);
    // cells covering the box from (x, z) to range ahead, grown by the width
    const ex = x + dx * range;
    const ez = z + dz * range;
    const g = halfWidth + 3;
    const c0 = Math.floor((Math.min(x, ex) - g) / CELL);
    const c1 = Math.floor((Math.max(x, ex) + g) / CELL);
    const r0 = Math.floor((Math.min(z, ez) - g) / CELL);
    const r1 = Math.floor((Math.max(z, ez) + g) / CELL);
    const wide = g + CORRIDOR_PAD_M;
    const slant = range > 2 * CELL && Math.abs(dz) > 0.2 && Math.abs(dx) > 0.2;
    let best = Infinity;
    const veil = this.veil;
    const on = this.veiled ? 1 : 2;
    this.found = -1;
    for (let cls = 0; cls < 3; cls++) {
      if (!(filter & (1 << cls))) continue;
      // no tram, bus or train near enough to reach into a corridor this short
      if (cls === 1 && range <= COARSE - TRANSIT_HALF_MAX_M && !this.transitAround(x, z)) continue;
      const ped = cls === 2;
      const hb = (lvl * 3 + cls) * BUCKETS;
      for (let r = r0; r <= r1; r++) {
        // a slanting corridor touches a few cells of each row, not the whole box round it (a tram is
        // long: its middle may be anywhere in the box)
        let ca = c0;
        let cb = c1;
        if (cls !== 1 && slant) {
          const ta = (r * CELL - z - wide) / dz;
          const tb = ((r + 1) * CELL - z + wide) / dz;
          const xa = x + dx * Math.min(range, Math.max(0, ta));
          const xb = x + dx * Math.min(range, Math.max(0, tb));
          ca = Math.max(c0, Math.floor((Math.min(xa, xb) - wide) / CELL));
          cb = Math.min(c1, Math.floor((Math.max(xa, xb) + wide) / CELL));
        }
        for (let c = ca; c <= cb; c++)
          for (let s = this.head[hb + Obstacles.bucket(c, r)]!; s >= 0; s = this.next[s]!) {
            if (s === skip0 || s === skip1 || s === skip2 || veil[s] === on) continue;
            const ox = A.pos[s * 4]! - x;
            const oz = A.pos[s * 4 + 2]! - z;
            const along = ox * dx + oz * dz;
            // a vehicle's extent along and across the corridor from its heading: one standing across
            // the corridor reaches into it by half its length (its centre alone used to be tested
            // against its half width, so a car's nose sticking into the lane was driven into)
            let gap: number;
            let cosD = 1;
            if (ped) {
              if (along + 0.3 <= 0 || along - 0.3 > range) continue;
              if (Math.abs(ox * dz - oz * dx) > halfWidth + this.halfW[s]!) continue;
              gap = Math.max(0, along - 0.3);
            } else {
              // its centre line clipped to the corridor widened by its half width: the box round a
              // diagonal tram reaches metres beside it, and cars stood for trams that were not in
              // their way, or counted as inside one 9 m off (user 2026-12-22: vanishing in view)
              const w = this.halfW[s]!;
              const hl = this.half[s]!;
              // no turn of it reaches the corridor (most of the bodies in these cells: no sine needed)
              const lC = ox * dz - oz * dx;
              if (along + hl + w <= 0 || along - hl - w > range || Math.abs(lC) > halfWidth + hl + w)
                continue;
              const oh = A.pos[s * 4 + 3]!;
              const ch = Math.cos(oh);
              const sh = Math.sin(oh);
              cosD = ch * dx + sh * dz;
              const c = Math.abs(cosD);
              const sn = Math.sqrt(Math.max(0, 1 - c * c));
              const aH = cosD * hl;
              if (along + Math.abs(aH) + sn * w <= 0 || along - Math.abs(aH) - sn * w > range) continue;
              const lH = (ch * dz - sh * dx) * hl;
              const wb = halfWidth + c * w;
              let e0 = -1;
              let e1 = 1;
              if (Math.abs(lH) < 1e-6) {
                if (Math.abs(lC) > wb) continue;
              } else {
                const ea = (-wb - lC) / lH;
                const eb = (wb - lC) / lH;
                e0 = Math.max(-1, Math.min(ea, eb));
                e1 = Math.min(1, Math.max(ea, eb));
                if (e0 > e1) continue;
              }
              const a0 = along + e0 * aH;
              const a1 = along + e1 * aH;
              if (Math.max(a0, a1) + sn * w <= 0) continue;
              const near = Math.min(a0, a1) - sn * w;
              if (near > range) continue;
              gap = Math.max(0, near);
            }
            if (!ped && sameDir > -2 && cosD < sameDir) continue;
            if (this.apart(skip0, s, ped ? Math.cos(A.pos[s * 4 + 3]! - h) : cosD)) continue;
            if (gap < best) {
              best = gap;
              this.found = s;
            }
          }
      }
    }
    return best;
  }

  /** The parked car whose body someone at (x, z), r metres wide each way, touches: its slot, or -1 (`skip`: not this one). */
  parkedAt(x: number, z: number, r: number, skip = -1): number {
    const c1 = Math.floor((x + 3.5) / CELL);
    const r1 = Math.floor((z + 3.5) / CELL);
    for (let q = Math.floor((z - 3.5) / CELL); q <= r1; q++)
      for (let c = Math.floor((x - 3.5) / CELL); c <= c1; c++)
        for (let s = this.headP[Obstacles.bucket(c, q)]!; s >= 0; s = this.nextP[s]!) {
          const dx = this.pool.pos[s * 4]! - x;
          const dz = this.pool.pos[s * 4 + 2]! - z;
          if (s !== skip && dx * dx + dz * dz < 16 && this.touches(s, x, z, 0, r, r)) return s;
        }
    return -1;
  }

  /** Whether the body of slot s overlaps the rectangle at (x, z) heading h (half length hl, half width hw). */
  touches(s: number, x: number, z: number, h: number, hl: number, hw: number): boolean {
    const P = this.pool.pos;
    const o = s * 4;
    return overlap(x, z, h, hl, hw, P[o]!, P[o + 2]!, P[o + 3]!, this.half[s]!, this.halfW[s]!);
  }

  /**
   * An agent whose body overlaps that rectangle: its slot, or -1. `filter` bits as in `ahead`; skip0 is
   * the mover, skip1 and skip2 are left out too.
   */
  hits(
    x: number,
    z: number,
    h: number,
    hl: number,
    hw: number,
    filter: number,
    skip0: number,
    skip1: number,
    skip2: number,
    lvl = 0,
  ): number {
    const pos = this.pool.pos;
    // (h 0: a person's square, asked for a thousand times a tick)
    const c = h === 0 ? 1 : Math.abs(Math.cos(h));
    const n = h === 0 ? 0 : Math.abs(Math.sin(h));
    for (let cls = 0; cls < 3; cls++) {
      if (!(filter & (1 << cls)) || (cls === 1 && !this.transitAround(x, z))) continue;
      const hb = (lvl * 3 + cls) * BUCKETS;
      const g = cls === 2 ? 0.5 : cls === 1 ? TRANSIT_HALF_MAX_M : 7;
      const gx = c * hl + n * hw + g;
      const gz = n * hl + c * hw + g;
      const c1 = Math.floor((x + gx) / CELL);
      const r1 = Math.floor((z + gz) / CELL);
      for (let r = Math.floor((z - gz) / CELL); r <= r1; r++)
        for (let q = Math.floor((x - gx) / CELL); q <= c1; q++)
          for (let s = this.head[hb + Obstacles.bucket(q, r)]!; s >= 0; s = this.next[s]!) {
            if (s === skip0 || s === skip1 || s === skip2) continue;
            const dx = pos[s * 4]! - x;
            const dz = pos[s * 4 + 2]! - z;
            const m = this.half[s]! + this.halfW[s]! + hl + hw;
            if (dx * dx + dz * dz > m * m || !this.touches(s, x, z, h, hl, hw)) continue;
            if (this.apart(skip0, s, Math.cos(this.pool.pos[s * 4 + 3]! - h))) continue;
            return s;
          }
    }
    return -1;
  }

  /** The slots of the bodies whose box may come within r m of (x, z), into `out`: how many. */
  around(
    x: number,
    z: number,
    r: number,
    filter: number,
    skip0: number,
    skip1: number,
    lvl: number,
    out: Int32Array,
  ): number {
    const P = this.pool.pos;
    let n = 0;
    for (let cls = 0; cls < 3; cls++) {
      if (!(filter & (1 << cls)) || (cls === 1 && !this.transitAround(x, z))) continue;
      const hb = (lvl * 3 + cls) * BUCKETS;
      const g = r + (cls === 2 ? 0.5 : cls === 1 ? TRANSIT_HALF_MAX_M : 7);
      const c1 = Math.floor((x + g) / CELL);
      const r1 = Math.floor((z + g) / CELL);
      for (let k = Math.floor((z - g) / CELL); k <= r1; k++)
        for (let q = Math.floor((x - g) / CELL); q <= c1; q++)
          for (let s = this.head[hb + Obstacles.bucket(q, k)]!; s >= 0; s = this.next[s]!) {
            if (s === skip0 || s === skip1 || n === out.length) continue;
            const dx = P[s * 4]! - x;
            const dz = P[s * 4 + 2]! - z;
            const m = r + this.half[s]!;
            if (
              dx * dx + dz * dz > m * m ||
              this.apart(skip0, s, Math.cos(P[s * 4 + 3]! - P[skip0 * 4 + 3]!))
            )
              continue;
            out[n++] = s;
          }
    }
    return n;
  }

  /**
   * `hits` for a body that may already touch others (a jam, traffic/acts.ts): one that overlaps the rectangle
   * grown by `m`, and more so than it does from where the body is now (px, pz, ph).
   */
  nearer(
    x: number,
    z: number,
    h: number,
    hl: number,
    hw: number,
    m: number,
    filter: number,
    skip0: number,
    skip1: number,
    px: number,
    pz: number,
    ph: number,
    lvl = 0,
  ): number {
    const P = this.pool.pos;
    for (let cls = 0; cls < 3; cls++) {
      if (!(filter & (1 << cls)) || (cls === 1 && !this.transitAround(x, z))) continue;
      const hb = (lvl * 3 + cls) * BUCKETS;
      const g = hl + hw + m + (cls === 2 ? 0.5 : cls === 1 ? TRANSIT_HALF_MAX_M : 7);
      const c1 = Math.floor((x + g) / CELL);
      const r1 = Math.floor((z + g) / CELL);
      for (let r = Math.floor((z - g) / CELL); r <= r1; r++)
        for (let q = Math.floor((x - g) / CELL); q <= c1; q++)
          for (let s = this.head[hb + Obstacles.bucket(q, r)]!; s >= 0; s = this.next[s]!) {
            if (s === skip0 || s === skip1) continue;
            const o = s * 4;
            if (!deeper(x, z, h, hl, hw, m, px, pz, ph, P[o]!, P[o + 2]!, P[o + 3]!, this.half[s]!, this.halfW[s]!)) continue; // prettier-ignore
            if (this.apart(skip0, s, Math.cos(P[o + 3]! - h))) continue;
            return s;
          }
    }
    return -1;
  }

  /**
   * Whether a tram, bus or train body overlaps the rectangle at (x, z) heading h (half length hl, half
   * width hw; exact, so a graze beside a diagonal tram is none). The slot found is in `found`.
   */
  insideTransit(x: number, z: number, h: number, hl: number, hw: number, skip: number, lvl = 0): boolean {
    const A = this.pool;
    const g = hl + 11; // (the longest section's half length and a little)
    const c0 = Math.floor((x - g) / CELL);
    const c1 = Math.floor((x + g) / CELL);
    const r0 = Math.floor((z - g) / CELL);
    const r1 = Math.floor((z + g) / CELL);
    for (let r = r0; r <= r1; r++)
      for (let c = c0; c <= c1; c++)
        for (
          let s = this.head[(lvl * 3 + 1) * BUCKETS + Obstacles.bucket(c, r)]!;
          s >= 0;
          s = this.next[s]!
        ) {
          if (s === skip || this.apart(skip, s, Math.cos(A.pos[s * 4 + 3]! - h))) continue;
          const o = s * 4;
          const l = this.half[s]!;
          if (!overlap(x, z, h, hl, hw, A.pos[o]!, A.pos[o + 2]!, A.pos[o + 3]!, l, this.halfW[s]!)) continue;
          this.found = s;
          return true;
        }
    return false;
  }

  /**
   * The nearest transit vehicle crossing the path of a mover at (x, z) heading h: a section whose
   * heading is more than ~37° off the mover's (|cos| < 0.8, so not one in the same or the opposite
   * lane) and whose body (its centre or either end) lies within `range` ahead and `halfWidth` across.
   * Trams cannot steer round anything, so cars give way to the ones crossing their lane. Returns the
   * clear distance (≥ 0) or Infinity.
   */
  crossingTransit(
    x: number,
    z: number,
    h: number,
    range: number,
    halfWidth: number,
    skip: number,
    lvl = 0,
  ): number {
    const A = this.pool;
    const dx = Math.cos(h);
    const dz = Math.sin(h);
    const ex = x + dx * range;
    const ez = z + dz * range;
    const g = halfWidth + 16; // a section's half length reaches into the corridor from beside it
    const c0 = Math.floor((Math.min(x, ex) - g) / CELL);
    const c1 = Math.floor((Math.max(x, ex) + g) / CELL);
    const r0 = Math.floor((Math.min(z, ez) - g) / CELL);
    const r1 = Math.floor((Math.max(z, ez) + g) / CELL);
    let best = Infinity;
    for (let r = r0; r <= r1; r++)
      for (let c = c0; c <= c1; c++)
        for (
          let s = this.head[(lvl * 3 + 1) * BUCKETS + Obstacles.bucket(c, r)]!;
          s >= 0;
          s = this.next[s]!
        ) {
          if (s === skip) continue;
          const oh = A.pos[s * 4 + 3]!;
          if (Math.abs(Math.cos(oh - h)) >= 0.8) continue;
          if (this.apart(skip, s, 0)) continue;
          // the section's centre line (centre ± half its length) clipped to the corridor: it used to be
          // probed at its middle and ends only, 5 m apart, and a section across the corridor between
          // them (wider than 4.5 m) was missed, so cars drove into passing trams
          const hx = Math.cos(oh) * this.half[s]!;
          const hz = Math.sin(oh) * this.half[s]!;
          const ox = A.pos[s * 4]! - x;
          const oz = A.pos[s * 4 + 2]! - z;
          const aC = ox * dx + oz * dz;
          const lC = ox * dz - oz * dx;
          const aH = hx * dx + hz * dz;
          const lH = hx * dz - hz * dx;
          const wb = halfWidth + this.halfW[s]!;
          let e0 = -1;
          let e1 = 1;
          if (Math.abs(lH) < 1e-6) {
            if (Math.abs(lC) > wb) continue;
          } else {
            const ea = (-wb - lC) / lH;
            const eb = (wb - lC) / lH;
            e0 = Math.max(-1, Math.min(ea, eb));
            e1 = Math.min(1, Math.max(ea, eb));
            if (e0 > e1) continue;
          }
          const a0 = aC + e0 * aH;
          const a1 = aC + e1 * aH;
          const near = Math.min(a0, a1);
          if (Math.max(a0, a1) <= 0 || near > range) continue;
          const gap = Math.max(0, near - this.halfW[s]!);
          if (gap < best) best = gap;
        }
    return best;
  }

  /** Slot of the obstacle `ahead` found (or -1). */
  found = -1;

  /**
   * True if any vehicle (not a person) on level `lvl` is within r metres of (x, z); `transitOnly`
   * looks for trams, buses and trains only. The slot found is in `found`: a tram, bus or train if
   * one is in range (people always make room for those), else a car. `onGround`: a point on the
   * ground (a pedestrian crossing): vehicles on a high deck over it do not count.
   */
  vehicleNear(x: number, z: number, r: number, lvl = 0, transitOnly = false, onGround = false): boolean {
    if (this.near(x, z, r, lvl, 1, onGround)) return true;
    return !transitOnly && this.near(x, z, r, lvl, 0, onGround);
  }

  /**
   * A car (`transit`: a tram, bus or train section) within r m of (x, z) that asked for room at tick
   * `since` or later (AgentPool.press).
   */
  pressingNear(x: number, z: number, r: number, since: number, transit: boolean, lvl = 0): boolean {
    return this.near(x, z, r, lvl, transit ? 1 : 0, false, Math.max(since, 1));
  }

  /**
   * A vehicle comes to (x, z) within `secs` seconds, from at most r m away, or its body lies there; `wide`:
   * half the way that is crossed (m). One that stands or has gone by does not count. `since` > 0 instead:
   * one before it that asked for room at that tick or later, though it stands.
   */
  coming(x: number, z: number, r: number, wide: number, secs: number, transit: boolean, since = 0): boolean {
    const A = this.pool;
    const g = r + (transit ? TRANSIT_HALF_MAX_M : 6);
    const c1 = Math.floor((x + g) / CELL);
    const r1 = Math.floor((z + g) / CELL);
    const hb = (transit ? 1 : 0) * BUCKETS;
    for (let rr = Math.floor((z - g) / CELL); rr <= r1; rr++)
      for (let c = Math.floor((x - g) / CELL); c <= c1; c++)
        for (let s = this.head[hb + Obstacles.bucket(c, rr)]!; s >= 0; s = this.next[s]!) {
          if (this.stand[s] === 2) continue;
          const ox = x - A.pos[s * 4]!;
          const oz = z - A.pos[s * 4 + 2]!;
          if (ox * ox + oz * oz > g * g) continue;
          const h = A.pos[s * 4 + 3]!;
          const hx = Math.cos(h);
          const hz = Math.sin(h);
          const nose = ox * hx + oz * hz - this.half[s]!;
          const side = Math.abs(oz * hx - ox * hz) - this.halfW[s]! - wide;
          if (nose <= 0.5) {
            // over it, or past it (one that stands there: bodyOnWay, crossing-wait.ts)
            if (since === 0 && side < 0 && A.vel[s]! > 0.1 && nose > -2 * this.half[s]! - 0.5)
              return this.hit(s);
            continue;
          }
          if (nose > r || side > 0.35 * nose) continue;
          if (since > 0 ? A.press[s]! >= since : A.vel[s]! > 0.5 && nose < secs * A.vel[s]!)
            return this.hit(s);
        }
    return false;
  }
  private hit(s: number): true {
    this.found = s;
    return true;
  }

  private near(
    x: number,
    z: number,
    r: number,
    lvl: number,
    cls: number,
    onGround: boolean,
    pressSince = 0,
  ): boolean {
    const A = this.pool;
    const c0 = Math.floor((x - r) / CELL);
    const c1 = Math.floor((x + r) / CELL);
    const r0 = Math.floor((z - r) / CELL);
    const r1 = Math.floor((z + r) / CELL);
    const r2 = r * r;
    for (let rr = r0; rr <= r1; rr++)
      for (let c = c0; c <= c1; c++)
        for (
          let s = this.head[(lvl * 3 + cls) * BUCKETS + Obstacles.bucket(c, rr)]!;
          s >= 0;
          s = this.next[s]!
        ) {
          const ox = A.pos[s * 4]! - x;
          const oz = A.pos[s * 4 + 2]! - z;
          if (
            ox * ox + oz * oz < r2 &&
            !(onGround && this.stand[s] === 2) &&
            (pressSince === 0 || A.press[s]! >= pressSince)
          ) {
            this.found = s;
            return true;
          }
        }
    return false;
  }
}
