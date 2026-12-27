// The brushes of the street sweepers: down and turning while it sweeps, up and still when it stands, still and
// without spray under reduced motion, and always inside the width the vehicle takes in the traffic.
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { Brushes, discShape, rollShape } from '../../src/render/agents/brushes';
import { KIND, kindLook } from '../../src/sim/kinds';

const look = kindLook(KIND.sweeper);

function drive(b: Brushes, speed: number, seconds: number, x0 = 0): number {
  let x = x0;
  for (let t = 0; t < seconds; t += 1 / 30) {
    x += speed / 30;
    b.begin(1 / 30, 800, 1);
    b.put(3, 77, look, x, 0, 0, 0, 1);
    b.commit();
  }
  return x;
}

describe('sweeper brushes', () => {
  it('turn on the ground while it sweeps, and are lifted and run out when it stands', () => {
    const b = new Brushes();
    const x = drive(b, 3, 4);
    expect(b.state(3)!.down).toBeCloseTo(1, 2);
    expect(b.state(3)!.spin).toBeGreaterThan(0.95);
    expect(b.drops.visible).toBe(true);
    drive(b, 0, 8, x);
    expect(b.state(3)!.down).toBeCloseTo(0, 2);
    expect(b.state(3)!.spin).toBeLessThan(0.05);
    expect(b.drops.visible).toBe(false);
  });

  it('stand still under reduced motion', () => {
    const b = new Brushes();
    b.still = true;
    drive(b, 3, 6);
    expect(b.state(3)!.spin).toBeLessThan(0.01);
    expect(b.drops.visible).toBe(false);
  });

  it('stay inside the width and length of the vehicle', () => {
    const b = new Brushes();
    drive(b, 0, 0.1);
    for (const batch of b.list) {
      const g = batch.mesh.geometry;
      const m = new THREE.Matrix4();
      const p = new THREE.Vector3();
      const at = g.getAttribute('position');
      for (let i = 0; i < batch.n; i++) {
        batch.mesh.getMatrixAt(i, m);
        for (let v = 0; v < at.count; v++) {
          p.fromBufferAttribute(at, v).applyMatrix4(m);
          expect(Math.abs(p.z)).toBeLessThan(look.width / 2 + 0.05);
          expect(Math.abs(p.x)).toBeLessThan(look.length / 2 + 0.05);
          expect(p.y).toBeGreaterThan(-0.06);
        }
      }
    }
  });

  it('are as simple as the rest of the vehicle', () => {
    const tri = (g: THREE.BufferGeometry): number => g.getAttribute('position').count / 3;
    expect(2 * tri(discShape()) + tri(rollShape())).toBeLessThan(900);
  });
});
