// The things of playgrounds and parks: right way up, of a size, cheap.
import { describe, expect, it } from 'vitest';
import { PLAY_KINDS, playShape } from '../../src/render/props/play-shapes';

describe('things in the parks', () => {
  it('are of a size, stand on the ground and cost little', () => {
    const top = [1.1, 3.1, 2.4, 1.85, 0.4, 1, 2.1, 0.01];
    for (let k = 0; k < PLAY_KINDS.length; k++) {
      const g = playShape(k);
      g.computeBoundingBox();
      const b = g.boundingBox!;
      expect(b.max.y).toBeLessThan(top[k]!);
      expect(b.min.y).toBeLessThan(0.01);
      expect(Math.max(b.max.x, -b.min.x, b.max.z, -b.min.z)).toBeLessThan(2);
      expect((g.index?.count ?? g.attributes.position!.count) / 3).toBeLessThan(1500);
      for (const v of g.attributes.position!.array) expect(Number.isFinite(v)).toBe(true);
    }
  });
});
