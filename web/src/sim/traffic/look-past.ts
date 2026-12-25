// Following beyond a short stretch of street (control.ts).
import type { SimWorld } from '../world';
import { IDM } from './idm';
import { targetLane } from './merge';
import type { StepCtx } from './stepper';
import { LONG_GAP_M, LONG_LEN_M } from './vehicles';

/** The queue beyond a short stretch is seen from its braking distance and this much more (m). */
export const LOOK_PAST_M = 8;

export const past = { gap: 0 };

/**
 * The next vehicle on vehicle i's way beyond link n (its next one, short and empty in its `lane`), and the gap to
 * it in `past.gap`; -1 none within its braking distance. Only link n was looked at: over a stretch of 3 m cars came
 * at full speed onto the queue behind it, and into its last car (2026-12-25).
 */
export function pastShort(
  c: StepCtx,
  w: SimWorld,
  i: number,
  n: number,
  lane: number,
  toEnd: number,
  v: number,
): number {
  const { L, V } = c;
  const reach = (v * v) / (2 * IDM.b) + LOOK_PAST_M;
  let d = toEnd + L.length[n]!;
  if (V.next2[i] === -1) V.next2[i] = c.win.nextOf(w, V, i, n, c.entry.hour);
  let from = n;
  for (let k = 0; k < 2; k++) {
    const m = k ? V.next3[i]! : V.next2[i]!;
    if (m < 0) return -1;
    lane = targetLane(c.net, L, c.J, from, m, lane);
    const mk = L.laneBase[m]! + lane;
    if (V.laneStart[mk]! < V.laneStart[mk + 1]!) {
      const j = V.order[V.laneStart[mk]!]!;
      if (j === i) return -1;
      past.gap = d + V.s[j]! - V.len[j]! - V.back[j]! - (V.len[j]! > LONG_LEN_M ? LONG_GAP_M : 0);
      return j;
    }
    d += L.length[m]!;
    if (d > reach) return -1;
    if (k === 0 && V.next3[i] === -1) V.next3[i] = c.win.nextOf(w, V, i, m, c.entry.hour);
    from = m;
  }
  return -1;
}
