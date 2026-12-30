import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { withoutGates } from '../../src/render/zoo/barriers';
import { Solid } from '../../src/render/zoo/build';

describe('barriers of the zoo', () => {
  it('end at a keepers’ gate, so that the gate is not in the wall', () => {
    const cut = withoutGates(['wall', 2, 'b', [0, 0, 10, 0, 10, 10]], [[5, 0.1, 0]]);
    expect(cut.map((l) => l[3])).toEqual([
      [0, 0, 3.4, 0],
      [6.6, 0, 10, 0, 10, 10],
    ]);
    expect(withoutGates(['wall', 2, 'b', [0, 0, 10, 0]], [[5, 4, 0]])).toHaveLength(1);
    expect(withoutGates(['mesh', 2, 'b', [0, 0, 10, 0]], [[5, 0, 0]])[0]![3]).toEqual([0, 0, 10, 0]);
  });
});

describe('what the zoo is built of', () => {
  /** Volume that the faces enclose (positive: all look outward), corners stored, triangles. */
  const measure = (f: (S: Solid) => void): [number, number, number] => {
    const S = new Solid([0, 0, 0]);
    f(S);
    const g = S.geometry()!;
    const [p, n, i] = [g.getAttribute('position'), g.getAttribute('normal'), g.index!];
    const at = (a: typeof p, k: number): THREE.Vector3 =>
      new THREE.Vector3().fromBufferAttribute(a, i.getX(k));
    let v = 0;
    for (let k = 0; k < i.count; k += 3) {
      const [a, b, c] = [at(p, k), at(p, k + 1), at(p, k + 2)];
      v += a.dot(b.clone().cross(c)) / 6;
      const flat = b.clone().sub(a).cross(c.clone().sub(a));
      expect(flat.dot(at(n, k)), 'a face is lit from its back').toBeGreaterThan(0);
    }
    return [v, p.count, i.count / 3];
  };

  it('shares its corners and faces outward', () => {
    const [pole, corners, faces] = measure((S) => S.pole([5, 0, 3], [5, 2, 3], 0.1, 0.08, 6));
    expect(pole).toBeCloseTo(0.0422, 3);
    expect([corners, faces]).toEqual([24, 20]);
    expect(measure((S) => S.board([0, 0, 0], [3, 0, 4], 0, 2, 0.1))).toEqual([expect.closeTo(1, 3), 20, 10]);
    expect(measure((S) => S.boulder(0, 0, 0, 1, 4))[0]).toBeGreaterThan(1);
  });

  it('leaves out only what stands in the ground', () => {
    const ends = measure((S) => S.pole([5, 0, 3], [5, 2, 3], 0.1, 0.1, 6, 'top'))[2];
    expect(ends).toBe(16);
  });
});
