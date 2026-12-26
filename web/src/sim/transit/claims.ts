// Track space claims (user 2026-12-09: trams deadlocked in threes at the Palackého náměstí triangle
// and drove into each other at merges). A tram used to see another only as a body within a few
// metres of its nose, so two trams reaching a merge or a crossing together both put their noses in
// and each then stood in the other's way. Now every transit vehicle claims the cells of its own path
// for the distance it needs to stop (more when faster); a vehicle whose path runs into a cell claimed
// earlier by another stops before it, like a tram waiting at the points for the one that has the
// route. The first claim wins (ties: the lower trip key); oncoming paths on parallel tracks share
// cells without claiming each other's. Two buffers: this tick's claims are checked against last
// tick's and this tick's so far.
import type { TransitData } from '../data/transit';
import { ShapeCursor } from './timetable';

/** Cell size (m): two parallel tracks (≥ 3 m apart) are never in one cell's diagonal. */
const CELL_M = 2;
const STEP_M = 1;
const SIZE = 1 << 14;
const MASK = SIZE - 1;
/**
 * Paths meeting at more than this heading difference (170°) are oncoming (parallel tracks), not in
 * conflict. It was 149°, which let a tram turning across the other track at a flat angle through.
 */
const ONCOMING_RAD = 2.97;
const EMPTY = -1;

class Table {
  readonly cell = new Int32Array(SIZE).fill(EMPTY);
  readonly owner = new Int32Array(SIZE);
  readonly since = new Int32Array(SIZE);
  readonly head = new Float32Array(SIZE);
  readonly used = new Int32Array(SIZE);
  n = 0;
  /** Claims not recorded because the table was full (stats). */
  dropped = 0;

  clear(): void {
    for (let k = 0; k < this.n; k++) this.cell[this.used[k]!] = EMPTY;
    this.n = 0;
  }

  /** Slot of `c` in the table, or −1. */
  find(c: number): number {
    let h = Math.imul(c, 0x9e3779b1) >>> 18;
    for (let p = 0; p < SIZE; p++, h = (h + 1) & MASK) {
      const v = this.cell[h]!;
      if (v === c) return h;
      if (v === EMPTY) return -1;
    }
    return -1;
  }

  put(c: number, owner: number, since: number, head: number): void {
    if (this.n >= SIZE / 2) {
      this.dropped++; // full enough: no more claims this tick
      return;
    }
    let h = Math.imul(c, 0x9e3779b1) >>> 18;
    for (let p = 0; p < SIZE; p++, h = (h + 1) & MASK) {
      const v = this.cell[h]!;
      if (v === EMPTY) {
        this.cell[h] = c;
        this.used[this.n++] = h;
        break;
      }
      if (v === c) break;
    }
    this.owner[h] = owner;
    this.since[h] = since;
    this.head[h] = head;
  }
}

export class TrackClaims {
  private prev = new Table();
  private cur = new Table();
  private readonly pt = new Float64Array(5);
  private readonly cursor = new ShapeCursor();
  /** Claims dropped by a full table so far (stats: a missed claim can let a follower claim past). */
  get dropped(): number {
    return this.prev.dropped + this.cur.dropped;
  }

  /** Whether trips `a` and `b` settle their ways elsewhere (track-rights.ts). */
  settled: (a: number, b: number) => boolean = () => false;

  /** The trip key whose claim stopped the last claim() call (−1 none). */
  found = -1;

  /** A new tick: last tick's claims become the ones to check against. */
  swap(): void {
    const t = this.prev;
    this.prev = this.cur;
    this.cur = t;
    this.cur.clear();
  }

  /**
   * Claims trip `key`'s path on `shape` from distance `from` over `reach` metres at tick `now`;
   * returns the distance along the path to the first cell claimed first by another trip (Infinity
   * if none), and claims only up to it.
   */
  claim(d: TransitData, shape: number, key: number, from: number, reach: number, now: number): number {
    this.found = -1;
    let lastCell = EMPTY;
    for (let x = STEP_M; x <= reach; x += STEP_M) {
      this.cursor.at(d, shape, from + x, this.pt);
      const c = cellOf(this.pt[0]!, this.pt[2]!);
      if (c === lastCell) continue;
      lastCell = c;
      const h = this.pt[3]!;
      const p = this.prev.find(c);
      let mine = now;
      if (p >= 0 && this.prev.owner[p] === key) mine = this.prev.since[p]!;
      if (this.beats(this.prev, p, key, mine, h) || this.beats(this.cur, this.cur.find(c), key, mine, h))
        return x;
      this.cur.put(c, key, mine, h);
    }
    return Infinity;
  }

  /** The claim in table slot p is another trip's, made earlier than `mine`, on a path not oncoming. */
  private beats(t: Table, p: number, key: number, mine: number, h: number): boolean {
    if (p < 0) return false;
    const o = t.owner[p]!;
    if (o === key || this.settled(key, o)) return false;
    let dh = Math.abs(t.head[p]! - h) % (2 * Math.PI);
    if (dh > Math.PI) dh = 2 * Math.PI - dh;
    if (dh > ONCOMING_RAD) return false;
    const s = t.since[p]!;
    if (s < mine || (s === mine && o < key)) {
      this.found = o;
      return true;
    }
    return false;
  }
}

function cellOf(x: number, z: number): number {
  const ix = Math.floor(x / CELL_M) + 20000;
  const iz = Math.floor(z / CELL_M) + 20000;
  return ix * 40000 + iz;
}
