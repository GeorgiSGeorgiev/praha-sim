// The stages of a signal controller and which light shows go in each (user 2026-12-22: "now goes left
// turning lane, now goes straight ... make sure that the system works and is not only visual").
// Phase plans of Prague's junctions are not published, so they are derived from the junction itself
// (estimates): each axis of approaches has a main stage (straight on and right, and left after giving
// way), and one whose approaches have a left lane of their own facing oncoming traffic gets a left
// stage after it, with a green arrow while everything it would cross stands. A right lane of its own
// also goes, on its arrow, in the left stage of the other axes: nothing it meets moves then. A light is
// named by a code: 0-2 the main stage of axis A, B, C; LEFT0 + axis its left arrow; RIGHT0 + axis its
// right arrow.
export const CYCLE_S = 80;
/** A controller with four or more stages runs a longer cycle (s). */
const CYCLE_LONG_S = 100;
export const AMBER_S = 3;
export const ALL_RED_S = 2;
const BETWEEN_S = AMBER_S + ALL_RED_S;
/** Green of a left-arrow stage (s). */
const LEFT_GREEN_S = 10;
export const LEFT0 = 3;
export const RIGHT0 = 6;
const CODES = 6;

export const GREEN = 0;
export const AMBER = 1;
export const RED = 2;

export class SignalStages {
  /** Per controller node: start and length (s) of the green of codes 0-5 (length 0: no such stage). */
  private readonly start: Float32Array;
  private readonly len: Float32Array;
  readonly cycle: Float32Array;

  constructor(
    n: number,
    private readonly groups: Uint8Array,
  ) {
    this.start = new Float32Array(CODES * n);
    this.len = new Float32Array(CODES * n);
    this.cycle = new Float32Array(n).fill(CYCLE_S);
  }

  /** Lays controller c's cycle; bit g of `left`: axis g has a left stage. */
  lay(c: number, left: number): void {
    const G = this.groups[c]!;
    let lefts = 0;
    for (let g = 0; g < G; g++) if ((left >> g) & 1) lefts++;
    const stages = G + lefts;
    const cycle = stages >= 4 ? CYCLE_LONG_S : CYCLE_S;
    this.cycle[c] = cycle;
    const main = Math.floor((cycle - stages * BETWEEN_S - lefts * LEFT_GREEN_S) / G);
    let t = 0;
    for (let g = 0; g < 3; g++) {
      const o = CODES * c + g;
      this.len[o] = g < G ? main : 0;
      this.start[o] = t;
      if (g < G) t += main + BETWEEN_S;
      const own = g < G && (left >> g) & 1;
      this.len[o + LEFT0] = own ? LEFT_GREEN_S : 0;
      this.start[o + LEFT0] = t;
      if (own) t += LEFT_GREEN_S + BETWEEN_S;
    }
  }

  hasLeft(c: number, g: number): boolean {
    return this.len[CODES * c + LEFT0 + g]! > 0;
  }

  /** GREEN, AMBER or RED of light `code` at second `cyc` of controller c's cycle. */
  state(c: number, code: number, cyc: number): number {
    if (code < RIGHT0) return this.one(c, code, cyc);
    const g = code - RIGHT0;
    let best = this.one(c, g, cyc);
    for (let h = 0; h < this.groups[c]! && best !== GREEN; h++)
      if (h !== g && this.len[CODES * c + LEFT0 + h]!) best = Math.min(best, this.one(c, LEFT0 + h, cyc));
    return best;
  }

  private one(c: number, code: number, cyc: number): number {
    const o = CODES * c + code;
    const len = this.len[o]!;
    if (!len) return RED;
    const T = this.cycle[c]!;
    const local = (cyc - this.start[o]! + T) % T;
    return local < len ? GREEN : local < len + AMBER_S ? AMBER : RED;
  }

  /** Seconds since the main green of axis g began at `cyc`, or -1 outside it; and what is left of it. */
  into(c: number, g: number, cyc: number): number {
    const o = CODES * c + g;
    const T = this.cycle[c]!;
    const local = (cyc - this.start[o]! + T) % T;
    return local < this.len[o]! ? local : -1;
  }

  mainLen(c: number, g: number): number {
    return this.len[CODES * c + g]!;
  }
}
