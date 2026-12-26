// Which vehicle is under the pointer: the nearest whose box the ray goes through, a little larger far away.
import type * as THREE from 'three';
import { isPedKind, isSignalKind, KIND, kindLook } from '../../sim/kinds';
import { FLAG_LEAVING, FLAG_UNDERGROUND } from '../../sim/protocol';
import { standsAt } from './pick-person';
import type { SimClient } from './sim-client';

/** Further away a vehicle is a few pixels, and a click is meant for what stands there (m). */
const REACH_M = 900;
/** Room around it for a pointer: this share of the distance. */
const SLACK = 0.004;

/** `under`: the underground trains are shown (the transit view), and can be picked too. */
export function pickVehicle(
  sim: SimClient,
  ground: (x: number, z: number) => number,
  ray: THREE.Ray,
  under: boolean,
): { id: number; distance: number } | null {
  const { origin: o, direction: d } = ray;
  let best: { id: number; distance: number } | null = null;
  for (let s = 0; s < sim.n; s++) {
    const kind = sim.kind[s]!;
    if (!sim.id[s] || kind === KIND.none || isPedKind(kind) || isSignalKind(kind)) continue;
    const flags = sim.flags[s]!;
    if (flags & FLAG_LEAVING || (flags & FLAG_UNDERGROUND && !under) || sim.presence[s]! < 0.5) continue;
    const dx = o.x - sim.pos[s * 4]!;
    const dz = o.z - sim.pos[s * 4 + 2]!;
    const far = Math.hypot(dx, dz);
    if (far > REACH_M) continue;
    const look = kindLook(kind);
    const more = SLACK * Math.hypot(far, 1);
    // (a cheap look first: past it by more than its length)
    const side = Math.abs(dx * d.z - dz * d.x) / (Math.hypot(d.x, d.z) || 1);
    if (Math.hypot(d.x, d.z) > 0.05 && side > look.length / 2 + look.width + more) continue;
    const h = sim.pos[s * 4 + 3]!;
    const [c, n] = [Math.cos(h), Math.sin(h)];
    const y0 = standsAt(sim, s, ground);
    const t = box(
      [dx * c + dz * n, o.y - (y0 + look.height / 2), dz * c - dx * n],
      [d.x * c + d.z * n, d.y, d.z * c - d.x * n],
      [look.length / 2 + more, look.height / 2 + more, look.width / 2 + more],
    );
    if (t !== null && t <= REACH_M && (!best || t < best.distance)) best = { id: sim.id[s]!, distance: t };
  }
  return best;
}

/** Where the ray from p along d enters the box of half sizes `half` round the origin; null: it misses. */
export function box(p: number[], d: number[], half: number[]): number | null {
  let t0 = 0;
  let t1 = Infinity;
  for (let k = 0; k < 3; k++) {
    if (Math.abs(d[k]!) < 1e-9) {
      if (Math.abs(p[k]!) > half[k]!) return null;
      continue;
    }
    const a = (-half[k]! - p[k]!) / d[k]!;
    const b = (half[k]! - p[k]!) / d[k]!;
    t0 = Math.max(t0, Math.min(a, b));
    t1 = Math.min(t1, Math.max(a, b));
  }
  return t0 <= t1 ? t0 : null;
}
