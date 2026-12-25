// Which person on the street is under the pointer: the one the ray passes nearest, of those drawn as people.
import type * as THREE from 'three';
import { isPedKind, KIND } from '../../sim/kinds';
import { FLAG_DRAPE, FLAG_LEAVING, FLAG_UNDERGROUND } from '../../sim/protocol';
import type { SimClient } from './sim-client';

/** Further away people are dots, and a click is meant for a house (m). */
const REACH_M = 300;
const BODY_M = 0.45;
/** Room around them for a pointer: this share of the distance. */
const SLACK = 0.006;
const HEIGHT_M = 1.8;

/** Height a person in slot s stands at (the drawn ground where the simulation has none of its own). */
export function standsAt(sim: SimClient, s: number, ground: (x: number, z: number) => number): number {
  const o = s * 4;
  const g = ground(sim.pos[o]!, sim.pos[o + 2]!);
  return sim.flags[s]! & FLAG_DRAPE || !(sim.pos[o + 1]! > g) ? g : sim.pos[o + 1]!;
}

export function slotOf(sim: SimClient, id: number): number {
  for (let s = 0; s < sim.n; s++) if (sim.id[s] === id) return s;
  return -1;
}

export function pickPerson(
  sim: SimClient,
  ground: (x: number, z: number) => number,
  ray: THREE.Ray,
): { id: number; distance: number } | null {
  const { origin: o, direction: d } = ray;
  let best: { id: number; distance: number } | null = null;
  let miss = Infinity;
  for (let s = 0; s < sim.n; s++) {
    const k = sim.kind[s]!;
    if (!sim.id[s] || !isPedKind(k) || k >= KIND.motorcycle) continue;
    if (sim.flags[s]! & (FLAG_UNDERGROUND | FLAG_LEAVING) || sim.presence[s]! < 0.5) continue;
    const dx = sim.pos[s * 4]! - o.x;
    const dz = sim.pos[s * 4 + 2]! - o.z;
    if (dx * dx + dz * dz > REACH_M * REACH_M) continue;
    const y = standsAt(sim, s, ground);
    const t = dx * d.x + (y + HEIGHT_M / 2 - o.y) * d.y + dz * d.z;
    if (!(t > 0) || t > REACH_M) continue;
    const py = o.y + d.y * t - y;
    const over = py < 0 ? -py : py > HEIGHT_M ? py - HEIGHT_M : 0;
    const off = Math.hypot(d.x * t - dx, d.z * t - dz, over);
    if (off > BODY_M + SLACK * t || off >= miss) continue;
    miss = off;
    best = { id: sim.id[s]!, distance: t };
  }
  return best;
}
