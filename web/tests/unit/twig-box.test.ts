import { describe, expect, it } from 'vitest';
import { KINDS, SPRITES } from '../../src/render/trees/kinds';
import { twigBox, twigsOf } from '../../src/render/trees/leaf-sheet';
import { buildTree, CORNER, LOW_QUADS, MID_QUADS, thinTree } from '../../src/render/trees/tree-build';

describe('the cards of a bare tree', () => {
  it('are cut to the twigs, and every twig is within', () => {
    for (const s of SPRITES) {
      const [x0, x1, y0, y1] = twigBox(s);
      for (const { p, w } of twigsOf(s)) {
        expect(Math.min(p[0], p[2]) - w).toBeGreaterThanOrEqual(Math.max(x0, 0));
        expect(Math.max(p[0], p[2]) + w).toBeLessThanOrEqual(x1);
        expect(p[1]).toBeGreaterThanOrEqual(y0);
        expect(p[3] + w).toBeLessThanOrEqual(y1);
      }
      expect((x1 - x0) * (y1 - y0), s).toBeLessThan(0.86);
    }
  });

  it('have straight, parallel edges, so that a part of one can be worked out from three corners', () => {
    for (const k of KINDS) {
      const mid = buildTree(k, MID_QUADS, 1);
      for (const m of [mid, thinTree(mid, LOW_QUADS)])
        for (let q = 0; q < m.length; q += 4 * CORNER) {
          if (m[q + 3]! < 0) continue;
          for (let i = 0; i < 3; i++) {
            const at = (c: number): number => m[q + c * CORNER + i]!;
            expect(at(0) + at(2)).toBeCloseTo(at(1) + at(3), 4);
          }
        }
    }
  });
});
