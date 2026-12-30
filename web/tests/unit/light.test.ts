import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { installToneMapping } from '../../src/render/air';
import { vivid } from '../../src/render/light';
import { bySquare, NearTrees, NearTreeSquares } from '../../src/render/tiles/near-trees';
import { TREE_SWAP } from '../../src/render/trees/tree-look';
import { midTree } from '../../src/render/trees/tree-models';

describe('light', () => {
  it('puts our tone curve in the slot three keeps for one', () => {
    expect(installToneMapping()).toBe(true);
    expect(installToneMapping()).toBe(true); // twice is harmless
    expect(THREE.ShaderChunk.tonemapping_pars_fragment.match(/vec3 CustomToneMapping/g)).toHaveLength(1);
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
    const near = new NearTrees(
      midTree(),
      mat,
      col,
      N,
      new THREE.MeshLambertMaterial(),
      new THREE.Sphere(),
      TREE_SWAP[1],
      'near',
    );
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

describe('building colours', () => {
  it('keep greys and brightness, lift soft colours, leave strong ones nearly alone', () => {
    const lum = (c: readonly number[]) => 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
    expect(vivid([0.4, 0.4, 0.4], 1.38)[0]).toBeCloseTo(0.4);
    const soft = vivid([0.35, 0.2, 0.15], 1.38);
    expect(lum(soft)).toBeCloseTo(lum([0.35, 0.2, 0.15]), 3);
    expect(soft[0] - soft[2]).toBeCloseTo(0.2 * 1.38, 2);
    const strong = vivid([0.46, 0.08, 0.02], 1.38);
    expect(strong[0]).toBeLessThan(0.47);
  });
});

describe('trees in squares', () => {
  it('keep every tree with its colour, and only the squares near by are made', () => {
    const n = 400;
    const [m, c] = [new Float32Array(n * 16), new Float32Array(n * 3)];
    for (let i = 0; i < n; i++) {
      m[i * 16] = m[i * 16 + 5] = m[i * 16 + 10] = 10;
      m[i * 16 + 12] = (i * 137) % 1000;
      m[i * 16 + 14] = (i * 311) % 1000;
      c[i * 3] = i;
    }
    const was = new Map([...Array(n).keys()].map((i) => [i, [m[i * 16 + 12], m[i * 16 + 14]]]));
    const starts = bySquare(m, c, n);
    expect(starts).toHaveLength(17);
    for (let i = 0; i < n; i++) expect([m[i * 16 + 12], m[i * 16 + 14]]).toEqual(was.get(c[i * 3]!));
    const all = new NearTreeSquares(
      new THREE.BufferGeometry(),
      m,
      c,
      starts,
      new THREE.Material(),
      100,
      50,
      'near',
    );
    const tile = new THREE.Group().add(all.root);
    tile.position.x = 3000;
    tile.updateMatrixWorld(true);
    tile.updateMatrixWorld = () => {};
    all.root.visible = all.castShadow = true;
    all.update(125, 2, 125);
    const made = all.root.children as THREE.InstancedMesh[];
    expect(made.length).toBeGreaterThan(0);
    expect(made[0]!.matrixWorld.elements[12]).toBe(3000);
    expect(made.length).toBeLessThan(9);
    const near = (i: number): boolean => Math.hypot(m[i * 16 + 12]! - 125, 2, m[i * 16 + 14]! - 125) < 100;
    const drawn = made.reduce((s, q) => s + q.count, 0);
    expect(drawn).toBeGreaterThanOrEqual([...Array(n).keys()].filter(near).length);
    expect(made.some((q) => q.castShadow)).toBe(true);
  });
});
