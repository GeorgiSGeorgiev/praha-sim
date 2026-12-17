// Over budget, the window removes vehicles hidden in the buffer (never in view), on the smallest
// roads first (traffic/window.ts).
import type { SimWorld } from '../world';
import type { Links } from './links';
import type { Vehicles } from './vehicles';

/**
 * Two passes: count the hidden vehicles per road class and share the excess over `budget` out from
 * class 9 down, then remove that many per class. `q`: a scratch array, one entry per class. Returns
 * how many were removed.
 */
export function thinHidden(w: SimWorld, V: Vehicles, L: Links, q: Int32Array, budget: number): number {
  const pos = w.agents.pos;
  q.fill(0);
  for (let i = 0; i < V.n; i++) {
    if (!V.alive[i]) continue;
    const o = V.slot[i]! * 4;
    if (w.window.hidden(pos[o]!, pos[o + 2]!)) q[L.cls[V.link[i]!]!]!++;
  }
  let excess = V.live - budget;
  for (let cls = 9; cls >= 0; cls--) {
    const take = Math.min(q[cls]!, Math.max(excess, 0));
    q[cls] = take;
    excess -= take;
  }
  let n = 0;
  for (let i = 0; i < V.n; i++) {
    if (!V.alive[i]) continue;
    const cls = L.cls[V.link[i]!]!;
    if (q[cls]! <= 0 || V.keep[i]) continue;
    const slot = V.slot[i]!;
    if (!w.window.hidden(pos[slot * 4]!, pos[slot * 4 + 2]!)) continue;
    q[cls]!--;
    w.agents.despawn(slot, false);
    V.remove(i);
    n++;
  }
  return n;
}
