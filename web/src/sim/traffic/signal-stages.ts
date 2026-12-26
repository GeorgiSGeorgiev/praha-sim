// The stages of a signal controller and who goes in each (M9 round 1, traffic step 3). A stage is a set of
// movements that never meet (signal-program.ts); the stages take turns with amber and an all-red time between them
// that lets the junction clear. A movement is named by the stages it goes in, one bit each; going in two stages in
// a row it stays green between them.
export const AMBER_S = 3;
/** At most this many stages a controller. */
export const MOST_STAGES = 12;

export const GREEN = 0;
export const AMBER = 1;
export const RED = 2;

export class SignalStages {
  /** Per controller node: stages, and the start and green length (s) of each. */
  readonly count: Uint8Array;
  private readonly start: Float32Array;
  private readonly len: Float32Array;
  readonly cycle: Float32Array;
  /** Per controller node: all lights red after the amber for this long (s). */
  readonly allRed: Float32Array;

  constructor(n: number) {
    this.count = new Uint8Array(n);
    this.start = new Float32Array(MOST_STAGES * n);
    this.len = new Float32Array(MOST_STAGES * n);
    this.cycle = new Float32Array(n).fill(80);
    this.allRed = new Float32Array(n).fill(2);
  }

  /** Lays controller c's cycle: the greens (s) of its stages in turn. */
  lay(c: number, greens: readonly number[], allRed: number): void {
    let t = 0;
    this.count[c] = greens.length;
    this.allRed[c] = allRed;
    greens.forEach((g, k) => {
      this.start[MOST_STAGES * c + k] = t;
      this.len[MOST_STAGES * c + k] = g;
      t += g + AMBER_S + allRed;
    });
    this.cycle[c] = t || 80;
  }

  /** The stage at second `cyc` of the cycle, or the one before it in the time between two. */
  private at(c: number, cyc: number): number {
    const o = MOST_STAGES * c;
    let k = this.count[c]! - 1;
    while (k > 0 && this.start[o + k]! > cyc) k--;
    return k;
  }

  /** GREEN, AMBER or RED for who goes in the stages `mask` at second `cyc` of controller c's cycle. */
  state(c: number, mask: number, cyc: number): number {
    const n = this.count[c]!;
    if (!n) return GREEN;
    const k = this.at(c, cyc);
    if (!((mask >> k) & 1)) return RED;
    const over = cyc - this.start[MOST_STAGES * c + k]! - this.len[MOST_STAGES * c + k]!;
    if (over < 0 || (mask >> ((k + 1) % n)) & 1) return GREEN;
    return over < AMBER_S ? AMBER : RED;
  }

  /** Seconds of green left at `cyc` for the stages `mask` (0: no green; Infinity: green all the time). */
  left(c: number, mask: number, cyc: number): number {
    if (this.state(c, mask, cyc) !== GREEN) return 0;
    const n = this.count[c]!;
    if (!n) return Infinity;
    const o = MOST_STAGES * c;
    const k = this.at(c, cyc);
    let t = this.start[o + k]! + this.len[o + k]! - cyc;
    for (let j = 1; j <= n; j++) {
      const q = (k + j) % n;
      if (!((mask >> q) & 1)) return t;
      t += AMBER_S + this.allRed[c]! + this.len[o + q]!;
    }
    return Infinity;
  }
}
