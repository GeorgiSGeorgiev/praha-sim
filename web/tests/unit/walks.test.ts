// Nobody slides: whoever moves takes as many steps as the ground they cover (user 2026-12-27: "people seem to slide
// instead of walk" at the Christmas markets: their legs stood still). Measured on what the shader gets (aPose).
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Fair } from '../../src/core/fairs';
import { Gait, WALK_RATE } from '../../src/render/agents/gait';
import { STEP_M } from '../../src/render/agents/person-pose';
import { Folk } from '../../src/render/fairs/folk';
import { Visitors } from '../../src/render/fairs/visitors';

/** How far the foot that stands moves over the ground, as a share of the way walked. */
const slip = (way: number, phase: number, step: number): number =>
  Math.abs(way - (phase * 2 * STEP_M * step) / Math.PI) / way;

function market(): Fair {
  const [N, stalls] = [100, [] as number[]];
  for (let k = 0; k < 5; k++) stalls.push(-6.6 + k * 3.3, 0, Math.PI / 2);
  const walk = [-250, -250, N, N, 0, N * N];
  return { id: 'm', kind: 'xmas', x: 0, z: 0, crowd: 900, stalls, walk, hours: [0, 24], visitors: 0.81, name: { cs: '', en: '' } } as Fair; // prettier-ignore
}

describe('walking people', () => {
  it('take their steps at any pace, slow ones too', () => {
    for (const v of [0.4, 0.6, 0.9, 1.3, 1.6]) {
      const g = new Gait(1);
      let x = 0;
      g.at(0, 5, x, 0, true, WALK_RATE, 1, 0.05);
      for (let k = 0; k < 60; k++) g.at(0, 5, (x += v * 0.05), 0, true, WALK_RATE, 1, 0.05);
      const from = g.phase[0]!;
      g.at(0, 5, x + v * 0.05, 0, true, WALK_RATE, 1, 0.05);
      const d = (g.phase[0]! - from + 2 * Math.PI) % (2 * Math.PI);
      expect(slip(v * 0.05, d, g.step[0]!), `at ${v} m/s`).toBeLessThan(v > 1.3 ? 0.2 : 0.05);
    }
  });

  it('at a market their legs go with them, and stand when they stand', () => {
    const V = new Visitors(new THREE.Scene());
    const f = market();
    const eye = new THREE.Vector3(0, 30, 40);
    // (all in the near batch, so its rows are the people in order)
    const near = new THREE.Vector3();
    const pose = V.batch.near.mesh.geometry.getAttribute('aPose') as THREE.InstancedBufferAttribute;
    let last: { at: Map<number, [number, number, number, number]> } | null = null;
    let [walked, slid, moving, still] = [0, 0, 0, 0];
    for (let t = 0; t < 900; t++) {
      V.begin(0.05, near);
      V.put(f, 3, 0.05, 0.05, 1, 1, false, eye, () => 0);
      const F = [...V.all()][0]!;
      const at = new Map<number, [number, number, number, number]>();
      let n = 0;
      for (let i = 0; i < F.n; i++) {
        if (F.on[i]! <= 0.01) continue;
        const [q, ph] = [pose.getX(n), pose.getY(n)];
        n++;
        if (F.serves(i)) continue;
        at.set(i, [F.x[i]!, F.z[i]!, 1 - q, ph]);
        const was = last?.at.get(i);
        if (t < 300 || !was) continue;
        const way = Math.hypot(F.x[i]! - was[0], F.z[i]! - was[1]);
        if (way > 0.02) {
          const d = (ph - was[3] + 2 * Math.PI) % (2 * Math.PI);
          moving++;
          walked += way;
          slid += Math.abs(way - (d * 2 * STEP_M * (1 - q)) / Math.PI);
        } else if (way === 0) still++;
      }
      last = { at };
    }
    expect(moving).toBeGreaterThan(1000);
    expect(still).toBeGreaterThan(1000);
    expect(slid / walked, 'share of the way slid').toBeLessThan(0.12);
  });

  it('most of those in the Old Town do not live in the city, those behind the counters do', () => {
    const F = new Folk({ ...market(), crowd: 8000 }, 9);
    let guests = 0;
    let all = 0;
    for (let i = 0; i < F.n; i++) {
      if (F.serves(i)) expect(F.guest(i)).toBe(false);
      else [guests, all] = [guests + (F.guest(i) ? 1 : 0), all + 1];
    }
    expect(all).toBeGreaterThan(20);
    expect(guests / all).toBeGreaterThan(0.6);
  });
});
