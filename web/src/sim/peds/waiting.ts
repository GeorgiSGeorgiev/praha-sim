// Where people stand while they wait to cross (user 2026-12-22: "people stand right at the edge while
// waiting instead of in a bigger cluster like in the real world", and stray people waiting on the
// carriageway held the traffic). The waiting place of a walkway begins where it is clear of every
// carriageway and tram track near its end: a sidewalk drawn along its road ends in the middle of the
// crossing street. From there back, each person takes the free place nearest the kerb in a loose
// grid of rows, so ten people make a group and not a line on the kerb.
import type { PedData } from '../data/peds';
import { inCarriageway } from '../traffic/carriageway';
import { linkPoint, type Links } from '../traffic/links';
import type { Signals } from '../traffic/signals';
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
const NONE = 255;

export class Waiting {
  /** Per link and side (2l + 1 for sign > 0): how far before its end the first row stands (NaN: not looked at). */
  private readonly back: Float32Array;
  /** ... and how far right of its walking line (m), where the line itself has no clear place. */
  private readonly side: Float32Array;
  /** Per link: taken places (bits). */
  private readonly taken: Uint32Array;
  /** Per person: place and the link it is on. */
  private readonly place: Uint8Array;
  private readonly at: Int32Array;
  private rev = -1;
  private readonly pt = new Float64Array(5);

  constructor(
    private readonly d: PedData,
    private readonly L: Links,
    cap: number,
  ) {
    this.back = new Float32Array(2 * L.n).fill(NaN);
    this.side = new Float32Array(2 * L.n);
    this.taken = new Uint32Array(L.n);
    this.place = new Uint8Array(cap).fill(NONE);
    this.at = new Int32Array(cap).fill(-1);
  }

  /** How far before the end of link l its first row waits, on side `sign` (±1). */
  base(l: number, sign: number, sig: Signals | null): number {
    if (sig && this.rev !== sig.groundRev) {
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

  /** Person i waits at the end of link l: takes the free place nearest the kerb (keeps the one it has). */
  take(P: Walkers, i: number, l: number): void {
    if (this.place[i] !== NONE && this.at[i] === l) return;
    this.free(i);
    const used = this.taken[l]!;
    // of the nearest free row, a column by chance of the person (their share of the width)
    for (let r = 0; r < ROWS; r++) {
      const c0 = Math.min(COLS - 1, Math.floor((P.off[i]! + 0.5) * COLS));
      for (let j = 0; j < COLS; j++) {
        const p = r * COLS + ((c0 + j) % COLS);
        if (used & (1 << p)) continue;
        this.taken[l] = used | (1 << p);
        this.place[i] = p;
        this.at[i] = l;
        return;
      }
    }
  }

  /** Person i waits no more (crosses, turns round, leaves). */
  free(i: number): void {
    const p = this.place[i]!;
    if (p === NONE) return;
    this.taken[this.at[i]!]! &= ~(1 << p);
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
    const row = p === NONE ? ROWS : Math.floor(p / COLS);
    return row * SPACE_M + (((p * 7) % 5) / 5) * JITTER_M * 2;
  }

  /** Metres right of the walking line the group on link l (side `sign`) stands. */
  aside(l: number, sign: number): number {
    return this.side[2 * l + (sign > 0 ? 1 : 0)]!;
  }

  /** Metres right of the middle of the group. */
  across(i: number): number {
    const p = this.place[i]!;
    if (p === NONE) return 0;
    const row = Math.floor(p / COLS);
    return (
      ((p % COLS) - (COLS - 1) / 2 + (row & 1 ? 0.5 : 0)) * SPACE_M + (((p * 11) % 7) / 7 - 0.5) * JITTER_M
    );
  }
}
