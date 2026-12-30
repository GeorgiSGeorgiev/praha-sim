import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { installToneMapping } from '../../src/render/air';
import { vivid } from '../../src/render/light';
import {
  bySquare,
  FarTreeSquares,
  NearTrees,
  NearTreeSquares,
  TreeSight,
} from '../../src/render/tiles/near-trees';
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
    expect(starts.near).toHaveLength(65);
    expect(starts.far).toHaveLength(5);
    for (let i = 0; i < n; i++) expect([m[i * 16 + 12], m[i * 16 + 14]]).toEqual(was.get(c[i * 3]!));
    const all = new NearTreeSquares(
      new THREE.BufferGeometry(),
      m,
      c,
      starts.near,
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
    const made = all.root.children.slice(1) as THREE.InstancedMesh[]; // (the first is never drawn)
    expect(made.length).toBeGreaterThan(0);
    expect(made[0]!.matrixWorld.elements[12]).toBe(3000);
    expect(made.length).toBeLessThan(17);
    const near = (i: number): boolean => Math.hypot(m[i * 16 + 12]! - 125, 2, m[i * 16 + 14]! - 125) < 100;
    const drawn = made.reduce((s, q) => s + q.count, 0);
    expect(drawn).toBeGreaterThanOrEqual([...Array(n).keys()].filter(near).length);
    expect(made.some((q) => q.castShadow)).toBe(true);
  });

  /** 400 trees over a tile of 1 km, picked into squares. */
  const wood = () => {
    const n = 400;
    const [m, c] = [new Float32Array(n * 16), new Float32Array(n * 3)];
    for (let i = 0; i < n; i++) {
      m[i * 16] = m[i * 16 + 5] = m[i * 16 + 10] = 10;
      m[i * 16 + 12] = (i * 137) % 1000;
      m[i * 16 + 14] = (i * 311) % 1000;
      c[i * 3] = i;
    }
    return { n, m, c, starts: bySquare(m, c, n) };
  };
  const placesOf = (meshes: THREE.InstancedMesh[]): string[] =>
    meshes.flatMap((q) => [...Array(q.count).keys()].map((i) => [...q.instanceMatrix.array.slice(i * 16 + 12, i * 16 + 15)].join())); // prettier-ignore

  it('far away: every tree once, and all that lie between the models and the draw distance', () => {
    const { n, m, c, starts } = wood();
    const far = new FarTreeSquares(new THREE.BufferGeometry(), m, c, starts.far, new THREE.Material(), 230);
    const meshes = far.root.children as THREE.InstancedMesh[];
    expect(meshes.reduce((s, q) => s + q.count, 0)).toBe(n);
    for (const [x, z, radius] of [
      [-900, 100, 1300],
      [100, 100, 600],
      [500, 500, 1500],
    ] as const) {
      // prettier-ignore
      far.update(x, 2, z, radius);
      const drawn = new Set(placesOf(meshes.filter((q) => q.visible)));
      for (let i = 0; i < n; i++) {
        const d = Math.hypot(m[i * 16 + 12]! - x, 2, m[i * 16 + 14]! - z);
        if (d > 230 && d < radius)
          expect(drawn.has([...m.slice(i * 16 + 12, i * 16 + 15)].join())).toBe(true);
      }
    }
    far.update(-900, 2, 100, 600);
    expect(meshes.every((q) => !q.visible)).toBe(true);
  });

  it('a tree behind the camera is not drawn, but its shadow is', () => {
    const { n, m, c, starts } = wood();
    const mid = new NearTreeSquares(new THREE.BufferGeometry(), m, c, starts.near, new THREE.Material(), 170, 150, 'near'); // prettier-ignore
    mid.root.visible = mid.castShadow = true;
    const cam = new THREE.PerspectiveCamera(45, 16 / 9, 1, 5000);
    cam.position.set(500, 20, 500);
    cam.lookAt(900, 0, 500);
    const sight = new TreeSight();
    sight.look(cam);
    mid.update(500, 20, 500, sight);
    const all = (mid.root.children.slice(1) as THREE.InstancedMesh[]).filter((q) => q.visible);
    const shades = all.filter((q) => q.castShadow);
    const drawn = placesOf(all);
    expect(drawn.length).toBeGreaterThan(0);
    expect(drawn.every((p) => Number(p.split(',')[0]) > 470)).toBe(true);
    const shadow = (q: THREE.InstancedMesh, when: 'onBeforeShadow' | 'onAfterShadow'): void =>
      (q[when] as unknown as () => void)();
    for (const q of shades) shadow(q, 'onBeforeShadow');
    const casting = new Set(placesOf(shades));
    for (const q of shades) shadow(q, 'onAfterShadow');
    expect(placesOf(shades)).toHaveLength(0);
    for (let i = 0; i < n; i++)
      if (Math.hypot(m[i * 16 + 12]! - 500, 20, m[i * 16 + 14]! - 500) < 150)
        expect(casting.has([...m.slice(i * 16 + 12, i * 16 + 15)].join())).toBe(true);
    mid.castShadow = false;
    expect(shades.every((q) => !q.visible)).toBe(true);
  });

  it('the light model leaves out only trees that the finer ones draw', () => {
    const { n, m, c, starts } = wood();
    const low = new NearTreeSquares(new THREE.BufferGeometry(), m, c, starts.near, new THREE.Material(), 290, 0, 'low', 120); // prettier-ignore
    low.root.visible = true;
    low.update(300, 2, 300);
    const drawn = new Set(placesOf(low.root.children.slice(1) as THREE.InstancedMesh[]));
    expect(drawn.size).toBeLessThan(n / 2);
    for (let i = 0; i < n; i++) {
      const d = Math.hypot(m[i * 16 + 12]! - 300, 2, m[i * 16 + 14]! - 300);
      if (d >= 120 && d < 290) expect(drawn.has([...m.slice(i * 16 + 12, i * 16 + 15)].join())).toBe(true);
    }
  });

  it('models that cast no shadow are picked for the picture alone, and none that shows is missing', () => {
    const { n, m, c, starts } = wood();
    const cam = new THREE.PerspectiveCamera(45, 16 / 9, 1, 5000);
    const sight = new TreeSight();
    const low = new NearTreeSquares(new THREE.BufferGeometry(), m, c, starts.near, new THREE.Material(), 290, 0, 'low'); // prettier-ignore
    low.root.visible = true;
    const frustum = new THREE.Frustum();
    const at = new THREE.Vector3();
    let most = 0;
    for (let turn = 0; turn < 24; turn++) {
      cam.position.set(480 + turn, 20 + turn * 3, 510);
      cam.lookAt(480 + 100 * Math.cos(turn), 0, 510 + 100 * Math.sin(turn));
      sight.look(cam);
      low.update(cam.position.x, cam.position.y, cam.position.z, sight);
      const shown = (low.root.children.slice(1) as THREE.InstancedMesh[]).filter((q) => q.visible);
      const drawn = new Set(placesOf(shown));
      most = Math.max(most, drawn.size);
      frustum.setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)); // prettier-ignore
      for (let i = 0; i < n; i++) {
        at.fromArray(m, i * 16 + 12);
        if (at.distanceTo(cam.position) > 290) continue;
        if (!frustum.intersectsSphere(new THREE.Sphere(at.clone().setY(at.y + 5), 5))) continue;
        expect(drawn.has([...m.slice(i * 16 + 12, i * 16 + 15)].join()), `turn ${turn} tree ${i}`).toBe(true);
      }
    }
    const round = [...Array(n).keys()].filter(
      (i) => Math.hypot(m[i * 16 + 12]! - 480, m[i * 16 + 14]! - 510) < 290,
    );
    expect(most).toBeLessThan(round.length * 0.75);
  });
});
