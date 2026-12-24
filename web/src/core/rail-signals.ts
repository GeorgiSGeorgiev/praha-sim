// What the railway signals show (B16). A main signal stands at red ("Stůj"); the next one on the way of a
// train shows green until its front has passed. Shunting signals stay blue (no shunting), distant signals
// yellow. The timetable moves the trains, not the signals: nothing here holds a train (simplified, estimate).

/** [x, z, heading of the trains it is for (degrees from north), 0 shunting 1 main 2 distant only]. */
export type SignalRow = [number, number, number, number];
export interface RailSignalsFile {
  version: number;
  signals: SignalRow[];
}

/** From the middle of the track to the mast, as pack/rail_signals.py places it (m). */
const ASIDE_M = 2.7;
/** The way of a train runs on a signal's track if it passes this near (m; tracks are 4 m and more apart). */
const TRACK_M = 1.9;

export class RailSignals {
  /** Per signal: 1 shows green. */
  readonly clear: Uint8Array;
  private readonly ux: Float32Array;
  private readonly uz: Float32Array;

  constructor(readonly rows: readonly SignalRow[]) {
    this.clear = new Uint8Array(rows.length);
    this.ux = Float32Array.from(rows, (r) => Math.sin((r[2] * Math.PI) / 180));
    this.uz = Float32Array.from(rows, (r) => -Math.cos((r[2] * Math.PI) / 180));
  }

  /** The first main signal on a way [x, z, x, z …] that starts at the front of a train, or -1. */
  next(way: readonly number[]): number {
    for (let i = 0; i + 3 < way.length; i += 2) {
      const [ax, az] = [way[i]!, way[i + 1]!];
      const [dx, dz] = [way[i + 2]! - ax, way[i + 3]! - az];
      const len = Math.hypot(dx, dz);
      if (len < 0.1) continue;
      let best = -1;
      let near = Infinity;
      for (let k = 0; k < this.rows.length; k++) {
        const r = this.rows[k]!;
        if (r[3] !== 1 || this.ux[k]! * dx + this.uz[k]! * dz < 0.7 * len) continue;
        const [px, pz] = [r[0] + this.uz[k]! * ASIDE_M - ax, r[1] - this.ux[k]! * ASIDE_M - az];
        const along = (px * dx + pz * dz) / len;
        if (along <= 0 || along > len || along >= near) continue;
        if (Math.abs(px * dz - pz * dx) / len < TRACK_M) [best, near] = [k, along];
      }
      if (best >= 0) return best;
    }
    return -1;
  }

  /** `ways`: of all trains now. Every signal that is not the next of one of them goes to red. */
  look(ways: readonly (readonly number[])[]): void {
    this.clear.fill(0);
    for (const w of ways) {
      const k = this.next(w);
      if (k >= 0) this.clear[k] = 1;
    }
  }
}
