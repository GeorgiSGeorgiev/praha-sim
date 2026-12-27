// The trams and buses now on the streets, as the traffic at junctions needs them (traffic/transit-way.ts): filled by
// the transit system at the end of its tick, read by the traffic in the next.

const MAX = 512;

export class StreetTransit {
  n = 0;
  /** Agent slot of the first section, the whole length (m), and whether it drives on as soon as it can. */
  readonly slot = new Int32Array(MAX);
  readonly len = new Float32Array(MAX);
  readonly goes = new Uint8Array(MAX);
  /** Agent slot of what holds it, or -1. */
  readonly by = new Int32Array(MAX);

  /** The stop it stands at now (x NaN: at none). */
  readonly stopX = new Float32Array(MAX);
  readonly stopZ = new Float32Array(MAX);

  add(slot: number, len: number, goes: boolean, by: number, stopX: number, stopZ: number): void {
    if (this.n >= MAX) return;
    const k = this.n++;
    this.slot[k] = slot;
    this.len[k] = len;
    this.goes[k] = goes ? 1 : 0;
    this.by[k] = by;
    this.stopX[k] = stopX;
    this.stopZ[k] = stopZ;
  }
}
