import { describe, expect, it } from 'vitest';
import {
  kindIndex,
  KINDS,
  KIND_TEXELS,
  SPRITES,
  TREE_KIND,
  treeKindTable,
} from '../../src/render/trees/kinds';
import {
  buildTree,
  CORNER,
  FINE_QUADS,
  LOW_QUADS,
  MID_QUADS,
  thinTree,
} from '../../src/render/trees/tree-build';

const LEN = 4 * CORNER;
/** The quads of a model that are drawn: their corners as [x, y, z, code]. */
function quads(a: Float32Array): number[][][] {
  const out: number[][][] = [];
  for (let q = 0; q < a.length; q += LEN) {
    const c = [0, 1, 2, 3].map((k) => Array.from(a.subarray(q + k * CORNER, q + k * CORNER + 4)));
    if (Math.hypot(...[0, 1, 2].map((i) => c[0]![i]! - c[2]![i]!)) > 0) out.push(c);
  }
  return out;
}

describe('trees', () => {
  it('have about twenty kinds that fit the flag byte, each with its own look', () => {
    expect(KINDS.length).toBeGreaterThanOrEqual(17);
    expect(KINDS.length - 1).toBeLessThanOrEqual(TREE_KIND);
    expect(new Set(KINDS.map((k) => k.id)).size).toBe(KINDS.length);
    expect(new Set(KINDS.map((k) => [k.aspect, k.bole, k.leaf, k.sprite, k.profile].join())).size).toBe(
      KINDS.length,
    );
    expect(new Set(KINDS.map((k) => k.sprite)).size).toBe(SPRITES.length);
    expect(treeKindTable()).toHaveLength(KINDS.length * KIND_TEXELS * 4);
    expect(treeKindTable().every((v) => Number.isFinite(v))).toBe(true);
  });

  it.each([
    ['fine', FINE_QUADS],
    ['mid', MID_QUADS],
    ['low', LOW_QUADS],
  ] as const)('%s models have a trunk, branches and leaves inside their size', (name, most) => {
    KINDS.forEach((k, i) => {
      const a = name === 'low' ? thinTree(buildTree(k, MID_QUADS, i), most) : buildTree(k, most, i);
      expect(a.length, k.id).toBeLessThanOrEqual(most * LEN);
      expect(a.every(Number.isFinite), k.id).toBe(true);
      const all = quads(a);
      const wood = all.filter((q) => q[0]![3]! < -0.5);
      const leaf = all.filter((q) => q[0]![3]! >= 0);
      expect(wood.length, k.id).toBeGreaterThan(8);
      expect(leaf.length, k.id).toBeGreaterThan(wood.length * 0.5);
      let [low, high, wide] = [0, 0, 0];
      for (const [x, y, z] of all.flat()) {
        low = Math.min(low, y!);
        high = Math.max(high, y!);
        wide = Math.max(wide, Math.hypot(x!, z!));
      }
      // (a shrub's stems start below the ground)
      expect(low, k.id).toBeGreaterThan(k.id === 'shrub' ? -0.29 : -0.16);
      expect(high, k.id).toBeLessThan(1.001);
      expect(wide, k.id).toBeLessThan(0.531);
      expect(
        wood.flat().some((c) => c[1]! < 0.02),
        k.id,
      ).toBe(true);
    });
  });

  it('a willow hangs lower than an oak, a poplar is far narrower', () => {
    const k = (id: string) => KINDS[kindIndex(id)]!;
    const middle = (id: string) => {
      const leaf = quads(buildTree(k(id), FINE_QUADS, 1)).filter((q) => q[0]![3]! >= 0);
      const y = leaf
        .flat()
        .map((c) => c[1]!)
        .sort((a, b) => a - b);
      return y[y.length >> 1]!;
    };
    expect(middle('willow')).toBeLessThan(middle('oak') + 0.02);
    expect(k('poplar').aspect).toBeLessThan(0.4 * k('oak').aspect);
  });
});
