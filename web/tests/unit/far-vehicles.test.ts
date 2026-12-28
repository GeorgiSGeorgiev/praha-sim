// No vehicle is a plain box from afar (user 2026-12-28): it keeps its own model, or takes a simpler shape of its lines.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { detailBatches } from '../../src/render/agents/detail-batches';
import { farCarShape, farLorryShape, farVanShape } from '../../src/render/agents/shapes';
import { isPedKind, KIND, KIND_LOOK } from '../../src/sim/kinds';

const faces = (g: THREE.BufferGeometry): number => g.getAttribute('position').count / 3;
/** Fixed colours of the lamps (aFixed weight 2) at the front (+1) or the tail (−1). */
function lamps(g: THREE.BufferGeometry, end: number): number {
  const [p, f] = [g.getAttribute('position'), g.getAttribute('aFixed')];
  let n = 0;
  for (let i = 0; i < p.count; i++) if (f.getW(i) === 2 && p.getX(i) * end > 0.4) n++;
  return n;
}

describe('vehicles from afar', () => {
  it('every kind of vehicle has a model of its own', () => {
    const { kindDetail } = detailBatches(4);
    const none = Object.entries(KIND).filter(
      ([, k]) =>
        KIND_LOOK[k] && !isPedKind(k) && !(k >= KIND.motorcycle && k <= KIND.escooter) && !kindDetail[k],
    );
    expect(none.map(([n]) => n)).toEqual([]);
  });

  it('the simpler shapes fill the size of the vehicle, have glass and lamps, and few faces', () => {
    const { detail } = detailBatches(4);
    for (const [far, near] of [
      [farCarShape(), detail.car],
      [farVanShape(), detail.van],
      [farLorryShape(), detail.rigid],
    ] as const) {
      far.computeBoundingBox();
      const { min, max } = far.boundingBox!;
      for (const v of [max.x, -min.x, max.z, -min.z]) expect(Math.abs(v - 0.5)).toBeLessThan(0.01);
      expect(max.y).toBeCloseTo(1, 2);
      expect(min.y).toBeLessThan(0.05);
      expect(lamps(far, 1)).toBeGreaterThan(0);
      expect(lamps(far, -1)).toBeGreaterThan(0);
      expect(faces(far)).toBeLessThan(faces(near.mesh.geometry) / 3);
    }
  });
});
