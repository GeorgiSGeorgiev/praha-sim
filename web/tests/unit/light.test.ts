import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { exposureAt, installToneMapping } from '../../src/render/light';
import { NearTrees } from '../../src/render/tiles/near-trees';
import { TREE_SWAP } from '../../src/render/tiles/tree-look';
import { setBareTrees, treeGeometry } from '../../src/render/tiles/tree-shape';

describe('light', () => {
  it('puts our tone curve in the slot three keeps for one', () => {
    expect(installToneMapping()).toBe(true);
    expect(installToneMapping()).toBe(true); // twice is harmless
    expect(THREE.ShaderChunk.tonemapping_pars_fragment.match(/vec3 CustomToneMapping/g)).toHaveLength(1);
  });

  it('opens up for a low sun, without a jump', () => {
    expect(exposureAt(16)).toBeGreaterThan(exposureAt(60) + 0.3);
    for (let a = -20; a < 65; a += 0.125) {
      expect(Math.abs(exposureAt(a + 0.125) - exposureAt(a))).toBeLessThan(0.01);
      expect(exposureAt(a)).toBeGreaterThanOrEqual(1.1);
    }
  });

  it('keeps the near tree within its size', () => {
    const g = treeGeometry();
    const p = g.getAttribute('position');
    expect(g.index!.count / 3).toBeLessThan(200);
    setBareTrees(false);
    expect(g.drawRange.count / 3).toBeLessThanOrEqual(90); // no twigs outside winter
    setBareTrees(true);
    expect(g.drawRange.count).toBe(Infinity);
    for (let i = 0; i < p.count; i++) {
      expect(p.getY(i)).toBeGreaterThanOrEqual(0);
      expect(p.getY(i)).toBeLessThan(1.1);
      expect(Math.hypot(p.getX(i), p.getZ(i))).toBeLessThan(0.5);
    }
  });

  it('hands every tree of the swap band to the full model, wherever the camera goes', () => {
    const N = 400;
    const mat = new Float32Array(N * 16);
    const col = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      mat[i * 16 + 12] = (i % 20) * 52;
      mat[i * 16 + 14] = Math.floor(i / 20) * 52;
      col[i * 3] = i; // tells the trees apart
    }
    const near = new NearTrees(mat, col, N, new THREE.MeshLambertMaterial(), new THREE.Sphere());
    near.mesh.visible = true;
    for (let s = 0; s < 120; s++) {
      const x = -300 + s * 13;
      const z = 200 + Math.sin(s / 9) * 400;
      near.update(x, 90, z);
      const got = new Set(
        Array.from(near.mesh.instanceColor!.array).filter((_, k) => k % 3 === 0 && k / 3 < near.mesh.count),
      );
      expect(got.size).toBe(near.mesh.count);
      for (let i = 0; i < N; i++)
        if (Math.hypot(mat[i * 16 + 12]! - x, 90, mat[i * 16 + 14]! - z) < TREE_SWAP[1])
          expect(got.has(i)).toBe(true);
    }
    expect(near.mesh.count).toBeLessThan(N);
  });
});
