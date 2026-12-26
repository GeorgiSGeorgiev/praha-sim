// Who of the people waits at a crossing or behind a vehicle, and for whom (waits.ts).
import type { SimWorld } from '../world';
import { WAIT, waitRow } from '../waits';
import type { PedData } from '../data/peds';
import type { Links } from '../traffic/links';
import type { CrossingSignals } from './crossing-signals';
import { heldFor, holdBefore } from './crossing-wait';
import type { Walkers } from './walkers';
import type { ZebraGaps } from './zebra-gaps';

/** Someone who gets on again within this long (s) is not listed. */
const LEAST_S = 1;

export function pedWaits(
  w: SimWorld,
  P: Walkers,
  d: PedData,
  L: Links,
  xsig: CrossingSignals | null,
  gaps: ZebraGaps | null,
  out: number[][],
): void {
  for (let i = 0; i < P.n; i++) {
    if (!P.alive[i] || P.far[i] || P.waitT[i]! < LEAST_S || P.timer[i]! > 0) continue;
    const n = P.next[i]!;
    if (n >= 0 && holdBefore(w, P, d, L, xsig, i, P.link[i]!, n, gaps))
      waitRow(w, out, P.slot[i]!, P.waitT[i]!, heldFor.why, heldFor.by);
    else if (P.still[i]) waitRow(w, out, P.slot[i]!, P.waitT[i]!, WAIT.pedSide, -1);
  }
}
