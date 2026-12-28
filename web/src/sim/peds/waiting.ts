// Where people stand while they wait to cross (user 2026-12-22: "people stand right at the edge while
// waiting instead of in a bigger cluster like in the real world", and stray people waiting on the
// carriageway held the traffic). The waiting place of a walkway begins where it is clear of every
// carriageway and tram track near its end: a sidewalk drawn along its road ends in the middle of the
// crossing street. From there back, each person takes the free place nearest the kerb in a loose
// grid of rows, so ten people make a group and not a line on the kerb. A crowd (a summer afternoon at the bridge
// tower, 2026-12-28: whoever came after the 24th stood inside the others) stands in more rows behind.
import type { PedData } from '../data/peds';
import { inCarriageway } from '../traffic/carriageway';
import { linkPoint, type Links } from '../traffic/links';
import type { Signals } from '../traffic/signals';
import { ARCH } from './archetypes';
import type { Walkers } from './walkers';

/** The first row stands this far back from the kerb, or from the end of a walkway off every road (m). */
const KERB_M = 0.7;
const END_M = 1.5;
/** Clear of a tram track's middle by this (m). */
const TRACK_M = 2.1;
/** The walk back for a clear place ends here (m). */
const BACK_MAX_M = 14;
const ASIDE_MAX_M = 10;
/** Places: rows of COLS at this spacing (m), shifted by up to JITTER_M. */
export const COLS = 4;
const ROWS = 6;
const SPACE_M = 0.85;
const JITTER_M = 0.22;
/** … and in a crowd, where there is room. */
const ROWS_MOST = 22;
/** Words of 32 places a link has. */
const WORDS = 3;
const NONE = 32 * WORDS - 1;
/** The widest row, where the walkway is too short for more of them. */
const COLS_MOST = 10;
/** Rows a bicycle takes. */
const BIKE_ROWS = 2;

export class Waiting {
  /** Per link and side (2l + 1 for sign > 0): how far before its end the first row stands (NaN: not looked at). */
  private readonly back: Float32Array;
  /** ... and how far right of its walking line (m), where the line itself has no clear place. */
  private readonly side: Float32Array;
  /** ... 2: people stand behind its start too, 1: not (0: not looked at). */
  private readonly deep: Uint8Array;
  /** Per link: taken places (WORDS words of bits). */
  private readonly taken: Uint32Array;
  /** Per person: place and the link it is on. */
  private readonly place: Uint8Array;
  private readonly at: Int32Array;
  /** ... how many rows that takes, and how many places one row of the group has. */
  private readonly rows: Uint8Array;
  private readonly cols: Uint8Array;
  private rev = -1;
  private readonly pt = new Float64Array(5);

  constructor(
    private readonly d: PedData,
    private readonly L: Links,
    cap: number,
  ) {
    this.back = new Float32Array(2 * L.n).fill(NaN);
    this.side = new Float32Array(2 * L.n);
    this.taken = new Uint32Array(L.n * WORDS);
    this.deep = new Uint8Array(2 * L.n);
    this.place = new Uint8Array(cap).fill(NONE);
    this.at = new Int32Array(cap).fill(-1);
    this.rows = new Uint8Array(cap).fill(1);
    this.cols = new Uint8Array(cap).fill(COLS);
  }

  /** How far before the end of link l its first row waits, on side `sign` (±1). */
  base(l: number, sign: number, sig: Signals | null): number {
    if (sig && this.rev !== sig.groundRev) {
      this.deep.fill(0);
      this.back.fill(NaN); // the roads or the tracks have just become known
      this.rev = sig.groundRev;
    }
    const k = 2 * l + (sign > 0 ? 1 : 0);
    let b = this.back[k]!;
    if (Number.isNaN(b)) b = this.back[k] = this.find(l, sign, sig);
    return b;
  }

  private find(l: number, sign: number, sig: Signals | null): number {
    const len = this.L.length[l]!;
    if (!sig) return END_M;
    const side = this.d.side[l >> 1]! * sign;
    const on = (back: number, aside: number): boolean => {
      linkPoint(this.d.net, this.L, l, Math.max(0, len - back), side + aside, 0, this.pt);
      const x = this.pt[0]!;
      const z = this.pt[2]!;
      return inCarriageway(sig.net, sig.links, x, z, 0) || (sig.nearTrack?.(x, z, TRACK_M) ?? false);
    };
    const max = Math.min(BACK_MAX_M, len);
    const k = 2 * l + (sign > 0 ? 1 : 0);
    // a short piece of walkway inside the crossing street has no clear place on its line: beside it then
    for (let a = 0; a <= ASIDE_MAX_M; a++)
      for (const u of a ? [side < 0 ? -1 : 1, side < 0 ? 1 : -1] : [0])
        for (let b = 0; b <= max; b += 0.5)
          if (!on(b, a * u)) {
            this.side[k] = a ? (a + KERB_M) * u : 0;
            return b ? Math.min(b + KERB_M, max) : Math.min(END_M, max);
          }
    this.side[k] = 0;
    return END_M; // on a road all along (a street people share with cars): as near its end as before
  }

  /**
   * Person i waits at the end of link l: takes the free place nearest the kerb (keeps the one it has). As many rows as
   * the walkway is long (a metre of pavement between a kerb and a corner has one), wider then where that is off the
   * road; as many columns as a pavement of its own width has room for. A bicycle takes the places behind it as well.
   */
  take(P: Walkers, i: number, l: number, sig: Signals | null): void {
    if (this.place[i] !== NONE && this.at[i] === l) return;
    this.free(i);
    const sign = P.sign[i]!;
    const e = l >> 1;
    const first = this.base(l, sign, sig);
    const fit = Math.max(1, Math.min(ROWS, Math.floor((this.L.length[l]! - first) / SPACE_M) + 1));
    // (a metre of pavement: behind its start as well, where that is off the road; else in one wide row)
    const deep = fit < ROWS && sig !== null && this.isDeep(l, sign, first, sig);
    const rows = deep ? ROWS : fit;
    const own = this.d.side[e]! !== 0;
    const cols = own
      ? Math.max(1, Math.min(COLS, Math.floor(this.d.width[e]! / SPACE_M) + 1))
      : Math.min(COLS_MOST, Math.ceil((COLS * ROWS) / rows));
    this.cols[i] = cols;
    const behind = P.arch[i] === ARCH.cyclist ? BIKE_ROWS : 1;
    const c0 = Math.min(cols - 1, Math.floor((P.off[i]! * Math.min(1, COLS / cols) + 0.5) * cols));
    // (on a road all along nobody stands farther back than before)
    const most = sig && !this.onRoad(l, sign, first, 1, cols, sig) ? ROWS_MOST : rows;
    for (let r = 0; r < most; r++)
      for (let j = 0; j < 2 * cols; j++) {
        // (the nearest to where they walk first, to both sides)
        const c = c0 + (j & 1 ? -((j + 1) >> 1) : j >> 1);
        const p = r * cols + c;
        if (c < 0 || c >= cols || p >= NONE) continue;
        let full = false;
        for (let k = 0; k < behind; k++) full ||= p + k * cols >= NONE || this.isTaken(l, p + k * cols);
        if (full) continue;
        if ((cols > COLS || r >= fit) && sig && this.onRoad(l, sign, first, p, cols, sig)) continue;
        for (let k = 0; k < behind; k++) this.mark(l, p + k * cols, true);
        this.rows[i] = behind;
        this.place[i] = p;
        this.at[i] = l;
        return;
      }
  }

  private isTaken(l: number, p: number): boolean {
    return (this.taken[l * WORDS + (p >> 5)]! & (1 << (p & 31))) !== 0;
  }

  private mark(l: number, p: number, on: boolean): void {
    const k = l * WORDS + (p >> 5);
    if (on) this.taken[k]! |= 1 << (p & 31);
    else this.taken[k]! &= ~(1 << (p & 31));
  }

  /** How deep the group on link l stands now (m behind its first row), with COLS in a row. */
  crowd(l: number): number {
    for (let k = WORDS - 1; k >= 0; k--) {
      const w = this.taken[l * WORDS + k]!;
      if (w) return ((32 * k + 31 - Math.clz32(w)) / COLS + 1) * SPACE_M;
    }
    return 0;
  }

  /** Behind the start of short link l there is room to stand, off the road. */
  private isDeep(l: number, sign: number, first: number, sig: Signals): boolean {
    const k = 2 * l + (sign > 0 ? 1 : 0);
    if (!this.deep[k]) this.deep[k] = this.onRoad(l, sign, first, 2 * COLS + 1, COLS, sig) ? 1 : 2;
    return this.deep[k] === 2;
  }

  /** How far behind the start of link l person i's place is (m; 0: on the link). */
  beyond(i: number, l: number, sign: number): number {
    if (this.place[i] === NONE || this.at[i] !== l) return 0;
    return Math.max(0, this.back[2 * l + (sign > 0 ? 1 : 0)]! + this.depth(i) - this.L.length[l]!);
  }

  /** Place p of the group on link l is on a road or a track. */
  private onRoad(l: number, sign: number, first: number, p: number, cols: number, sig: Signals): boolean {
    const back = first + Math.floor(p / cols) * SPACE_M;
    const lat = this.d.side[l >> 1]! * sign + this.aside(l, sign) + this.beside(p, cols);
    const at = this.L.length[l]! - back;
    linkPoint(this.d.net, this.L, l, Math.max(0, at), lat, 0, this.pt);
    const over = Math.min(at, 0);
    const x = this.pt[0]! + Math.cos(this.pt[3]!) * over;
    const z = this.pt[2]! + Math.sin(this.pt[3]!) * over;
    return inCarriageway(sig.net, sig.links, x, z, 0) || (sig.nearTrack?.(x, z, TRACK_M) ?? false);
  }

  /** Person i waits no more (crosses, turns round, leaves). */
  free(i: number): void {
    if (this.place[i] === NONE) return;
    for (let k = 0; k < this.rows[i]!; k++) this.mark(this.at[i]!, this.place[i]! + k * this.cols[i]!, false);
    this.place[i] = NONE;
    this.at[i] = -1;
  }

  /** Person i has a place on link l. */
  has(i: number, l: number): boolean {
    return this.place[i] !== NONE && this.at[i] === l;
  }

  /** Metres behind the first row of person i's place (no place: the back of the group). */
  depth(i: number): number {
    const p = this.place[i]!;
    const row = p === NONE ? ROWS : Math.floor(p / this.cols[i]!);
    return row * SPACE_M + (((p * 7) % 5) / 5) * JITTER_M * 2;
  }

  /** Metres right of the walking line the group on link l (side `sign`) stands. */
  aside(l: number, sign: number): number {
    return this.side[2 * l + (sign > 0 ? 1 : 0)]!;
  }

  /** Metres right of the middle of the group. */
  across(i: number): number {
    const p = this.place[i]!;
    return p === NONE ? 0 : this.beside(p, this.cols[i]!) + (((p * 11) % 7) / 7 - 0.5) * JITTER_M;
  }

  private beside(p: number, cols: number): number {
    const row = Math.floor(p / cols);
    return ((p % cols) - (cols - 1) / 2 + (row & 1 && cols > 1 ? 0.5 : 0)) * SPACE_M;
  }
}
