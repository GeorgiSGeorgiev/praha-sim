import { describe, expect, it } from 'vitest';
import { offsets } from '../../src/render/worker/ribbon-mesh';
import { markStrip, raisedAt, raisedMap } from '../../src/render/worker/raised';

describe('where the road ribbons lie', () => {
  const map = raisedMap(100);
  // a road 6 m wide with a bend, and a path that leaves the tile
  markStrip(map, 100, offsets([10, 50, 80], [20, 20, 60], 3));
  markStrip(map, 100, offsets([-20, 5], [90, 90], 1));
  const at = (x: number, z: number): number => raisedAt(map, 100, x, z);

  it('is whole on a road and nothing beside it', () => {
    for (const [x, z] of [[12, 20], [30, 22], [49, 19], [65, 40], [79, 58], [1, 90]]) expect(at(x!, z!)).toBe(1); // prettier-ignore
    for (const [x, z] of [[8, 20], [30, 24.5], [30, 15], [50, 40], [7, 90], [99, 99]]) expect(at(x!, z!)).toBe(0); // prettier-ignore
  });
  it('one steps up over the edge within half a metre, without a jump', () => {
    let was = at(30, 22);
    for (let z = 22; z < 24; z += 0.05) {
      expect(Math.abs(at(30, z) - was)).toBeLessThan(0.16);
      was = at(30, z);
    }
    expect(at(30, 23)).toBeGreaterThan(0.2);
    expect(at(30, 23)).toBeLessThan(0.8);
  });
});
