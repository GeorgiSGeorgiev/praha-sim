// City-wide props in squares (render/props/squares.ts): the same triangles, bounds small enough to be left out.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { inSquares, showNear, SQUARE_M } from '../../src/render/props/squares';

function city(indexed: boolean): THREE.BufferGeometry {
  const pos: number[] = [];
  for (let i = 0; i < 300; i++) {
    const [x, z] = [((i * 977) % 9000) - 4500, ((i * 613) % 7000) - 3000];
    pos.push(x, 200, z, x + 2, 200, z, x, 203, z + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  if (indexed) g.setIndex(Array.from({ length: 900 }, (_, i) => 899 - i));
  return g;
}

describe('props in squares', () => {
  it.each([false, true])('keeps every triangle once (indexed: %s)', (indexed) => {
    const g = city(indexed);
    const parts = inSquares(g);
    expect(parts.length).toBeGreaterThan(100);
    const seen: number[] = [];
    for (const c of parts) {
      expect(c.getAttribute('position')).toBe(g.getAttribute('position'));
      expect(c.boundingSphere!.radius).toBeLessThan(SQUARE_M);
      const a = c.getIndex()!.array;
      for (let k = c.drawRange.start; k < c.drawRange.start + c.drawRange.count; k++) seen.push(a[k]!);
    }
    expect(seen.sort((a, b) => a - b)).toEqual(Array.from({ length: 900 }, (_, i) => i));
  });

  it('looks from a street at a few of them only', () => {
    const parts = inSquares(city(false));
    const cam = new THREE.PerspectiveCamera(50, 16 / 9, 1, 12000);
    cam.position.set(0, 205, 0);
    cam.updateMatrixWorld();
    const f = new THREE.Frustum().setFromProjectionMatrix(
      new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse),
    );
    const seen = parts.filter((c) => f.intersectsSphere(c.boundingSphere!)).length;
    expect(seen).toBeLessThan(parts.length * 0.45);
  });

  it('shows what is near enough to be seen, and only that', () => {
    const eye = new THREE.Vector3(200, 230, -100);
    const meshes = inSquares(city(false)).map((c) => new THREE.Mesh(c));
    showNear(meshes, eye, 750);
    const shown = meshes.filter((m) => m.visible);
    expect(shown.length).toBeLessThan(25);
    const p = new THREE.Vector3();
    for (const m of meshes) {
      const pos = m.geometry.getAttribute('position');
      const a = m.geometry.getIndex()!.array;
      const { start, count } = m.geometry.drawRange;
      for (let k = start; k < start + count; k++)
        if (p.fromBufferAttribute(pos, a[k]!).distanceTo(eye) < 750) expect(m.visible).toBe(true);
    }
  });
});
