import { describe, expect, it } from 'vitest';
import {
  kindIndex,
  KINDS,
  KIND_TEXELS,
  SPRITES,
  TREE_KIND,
  treeKindTable,
} from '../../src/render/trees/kinds';
import { buildTree, CORNER, FINE_QUADS, LOW_QUADS, MID_QUADS } from '../../src/render/trees/tree-build';
import { LOW_SPRAYS, MID_SPRAYS, shownBare, treeModels } from '../../src/render/trees/tree-lighter';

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
      const a = treeModels(k, i)[name];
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

  it('the lighter models are the full one with some of its sprays, each larger, at the same places', () => {
    const middle = (a: Float32Array, q: number): number[] =>
      [0, 1, 2].map((e) => (a[q * LEN + e]! + a[q * LEN + 2 * CORNER + e]!) / 2);
    KINDS.forEach((k, i) => {
      const { fine, mid, low } = treeModels(k, i);
      const box = (a: Float32Array): number[] => {
        const all = quads(a).flat();
        return [Math.max(...all.map((c) => c[1]!)), Math.max(...all.map((c) => Math.hypot(c[0]!, c[2]!)))];
      };
      for (const [a, n] of [
        [mid, MID_SPRAYS],
        [low, LOW_SPRAYS],
      ] as const) {
        // prettier-ignore
        // (a mean over the sprays, in tree heights: a grown one at the crown's edge is moved in)
        let off = 0;
        for (let q = 0; q < n; q++) {
          const by = middle(fine, q).map((v, e) => (v - middle(a, q)[e]!) * (e === 1 ? 1 : k.aspect));
          off += Math.hypot(...by) / n;
          // the same picture, light and number
          expect([a[q * LEN + 3], a[q * LEN + 7]], k.id).toEqual([fine[q * LEN + 3], fine[q * LEN + 7]]);
        }
        expect(off, k.id).toBeLessThan(k.habit === 'bush' ? 0.1 : 0.05); // (a bush is a metre or two high)
        const [was, is] = [box(fine), box(a)];
        expect(Math.abs(was[0]! - is[0]!), `${k.id} height`).toBeLessThan(0.1);
        expect(Math.abs(was[1]! - is[1]!), `${k.id} width`).toBeLessThan(0.09);
      }
      // bare, a tree goes on with twigs that showed already
      const known = [...Array(MID_SPRAYS).keys()].filter((q) =>
        shownBare(Math.floor(fine[q * LEN + 7]! / 2)),
      );
      expect(known.length, k.id).toBeGreaterThan(0.95 * MID_SPRAYS);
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
