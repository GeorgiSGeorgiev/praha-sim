// More people walk where a market or festival is open (core/fairs.ts, fairs.json): the walkways round it
// are filled denser, by how busy it is at this hour and how big it is.
import { busyAt, fairAt, type Fair, type FairsFile, type FairState } from '../../core/fairs';
import { pragueParts } from '../../core/clock';
import type { PedData } from '../data/peds';

/** Walkways this near a fair's stalls get its visitors (m). */
const NEAR_M = 45;
/** Times the usual density by a small and by the largest fair at its busiest (estimates). */
const MORE = [1.4, 3.2] as const;
const LARGE = 8000;

export class FairCrowds {
  /** Per walkway edge: times its usual density now. */
  readonly more: Float32Array;
  private readonly edges: Int32Array[] = [];
  private readonly st: FairState = { stands: false, open: false, since: 0, left: 0 };
  open = 0;

  constructor(
    d: PedData,
    private readonly fairs: readonly Fair[],
  ) {
    const net = d.net;
    const E = net.edgeFrom.length;
    this.more = new Float32Array(E).fill(1);
    for (const f of fairs) {
      const at = [f.x, f.z];
      const S = f.stalls ?? [];
      for (let k = 0; k < S.length; k += 12) at.push(S[k]!, S[k + 1]!);
      const near: number[] = [];
      for (let e = 0; e < E; e++) {
        const v = (net.vertStart[e]! + net.vertStart[e + 1]!) >> 1;
        const x = net.vx[v]!;
        const z = net.vz[v]!;
        for (let k = 0; k < at.length; k += 2)
          if (Math.abs(at[k]! - x) < NEAR_M && Math.abs(at[k + 1]! - z) < NEAR_M) {
            near.push(e);
            break;
          }
      }
      this.edges.push(Int32Array.from(near));
    }
  }

  static of(d: PedData, f: FairsFile): FairCrowds | null {
    return f.version === 1 ? new FairCrowds(d, f.fairs) : null;
  }

  /** `tourists`: the weather's share still out. */
  setTime(epochMs: number, tourists: number, fast = false): void {
    const h = pragueParts(epochMs).hours;
    this.more.fill(1);
    this.open = 0;
    for (let k = 0; k < this.fairs.length; k++) {
      const f = this.fairs[k]!;
      const busy = busyAt(f, fairAt(f, epochMs, this.st, fast), h) * tourists;
      if (busy <= 0) continue;
      this.open++;
      const size = Math.sqrt(Math.min(1, f.crowd / LARGE));
      const m = 1 + busy * (MORE[0] - 1 + (MORE[1] - MORE[0]) * size);
      const E = this.edges[k]!;
      for (let i = 0; i < E.length; i++) if (this.more[E[i]!]! < m) this.more[E[i]!] = m;
    }
  }
}
