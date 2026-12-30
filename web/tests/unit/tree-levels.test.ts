import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  ballOf,
  bySquare,
  FarTreeSquares,
  NearTreeSquares,
  TreeSight,
} from '../../src/render/tiles/near-trees';
import {
  HOLD_S,
  levelOf,
  STEP_S,
  TREE_REACH,
  TREE_STEPS,
  TreeLevels,
} from '../../src/render/trees/tree-levels';

const N = 900;
const DT = 1 / 60;
/** 900 trees over a tile of 1 km, 6 to 25 m high. */
function wood() {
  const [m, c] = [new Float32Array(N * 16), new Float32Array(N * 3)];
  for (let i = 0; i < N; i++) {
    m[i * 16] = m[i * 16 + 10] = 8;
    m[i * 16 + 5] = 6 + (i % 20);
    m[i * 16 + 12] = (i * 137.31) % 1000;
    m[i * 16 + 14] = (i * 311.17) % 1000;
    c[i * 3] = i;
    c[i * 3 + 1] = i % 23;
    c[i * 3 + 2] = (i * 0.618) % 1;
  }
  const starts = bySquare(m, c, N);
  const levels = new TreeLevels(m, c, N, starts.near, (a, b) => ballOf(m, a, b));
  return { m, c, starts, levels };
}
const off = (m: Float32Array, i: number, x: number, y: number, z: number): number =>
  Math.hypot(m[i * 16 + 12]! - x, m[i * 16 + 13]! - y, m[i * 16 + 14]! - z);
/** Stay at a place for so long (s). */
const stay = (l: TreeLevels, x: number, y: number, z: number, s: number, zoom = 1): void => {
  for (let t = 0; t < s; t += DT) l.update(x, y, z, DT, zoom);
};

describe('how detailed a tree is drawn', () => {
  it('has clearly different distances for up and down', () => {
    for (const s of TREE_STEPS) expect(s.out / s.into).toBeGreaterThanOrEqual(1.2);
    for (let k = 1; k < 3; k++) expect(TREE_STEPS[k]!.into).toBeGreaterThan(TREE_STEPS[k - 1]!.out);
  });

  it('never changes while the camera turns on the spot, also for trees that leave the picture', () => {
    const { m, c, levels } = wood();
    const cam = new THREE.PerspectiveCamera(50, 16 / 9, 1, 5000);
    cam.position.set(480, 12, 520);
    const fine = new NearTreeSquares(
      new THREE.BufferGeometry(),
      m,
      c,
      levels,
      new THREE.Material(),
      0,
      'fine',
    );
    const sight = new TreeSight();
    stay(levels, 480, 12, 520, 1);
    const was = levels.level.slice();
    const drawn = new Map<string, string>(); // every tree looks the same whenever it is in the picture
    for (let a = 0; a <= 720; a += 3) {
      cam.rotation.set(0, (a * Math.PI) / 180, 0);
      sight.look(cam);
      levels.update(480, 12, 520, DT);
      fine.update(480, 12, 520, sight);
      for (const q of fine.root.children.slice(1) as THREE.InstancedMesh[])
        for (let i = 0; i < q.count; i++) {
          const place = [...q.instanceMatrix.array.slice(i * 16, i * 16 + 16)].join();
          const look = [...q.instanceColor!.array.slice(i * 3, i * 3 + 3)].join();
          expect(drawn.get(place) ?? look).toBe(look);
          drawn.set(place, look);
        }
    }
    expect(drawn.size).toBeGreaterThan(10);
    expect(levels.level).toEqual(was);
    expect(levels.changes).toBe(0);
  });

  it('changes at most once while the camera goes to and fro by some metres', () => {
    const { levels } = wood();
    stay(levels, 400, 10, 500, 1);
    let was = levels.level.slice();
    const times = new Uint8Array(N);
    for (let f = 0; f < 20 * 120; f++) {
      levels.update(400 + 5 * Math.sin((f / 120) * Math.PI * 2), 10, 500, DT);
      levels.level.forEach((v, i) => {
        if (Number.isInteger(was[i]!) && v !== was[i]) times[i]!++;
      });
      was = levels.level.slice();
    }
    expect(Math.max(...times)).toBeLessThanOrEqual(1);
  });

  it.each([1, 12])(
    'a zoom in and out, %i times as fast: up and down once at most, and done when it ends',
    (fast) => {
      const { m, levels } = wood();
      const heights = Array.from({ length: Math.round(240 / fast) }, (_, i) => 1800 * (8 / 1800) ** (i / (240 / fast - 1))); // prettier-ignore
      const at = (h: number): void => levels.update(500, h, 500, DT);
      for (const h of [1800, 1800]) at(h);
      expect(levels.level.every((v) => v === 3)).toBe(true);
      let was = levels.level.slice();
      for (const h of heights) {
        at(h);
        expect(levels.level.findIndex((v, i) => v > was[i]!)).toBe(-1);
        was = levels.level.slice();
      }
      // trees near the camera are there in full when the zoom stops, and nothing changes afterwards but the last bit
      stay(levels, 500, 8, 500, 0.2);
      levels.level.forEach((v, i) => off(m, i, 500, 8, 500) < 40 && expect(v).toBe(0));
      // out again and straight in: nothing has gone back yet
      const near = levels.level.slice();
      for (const h of [...heights].reverse()) at(h);
      for (const h of heights) at(h);
      if (fast > 1) levels.level.forEach((v, i) => near[i] === 0 && expect(v).toBe(0));
      // out for good: down once
      for (const h of [...heights].reverse()) at(h);
      was = levels.level.slice();
      for (let f = 0; f < (HOLD_S * 3 + STEP_S * 3 + 1) * 60; f++) {
        at(1800);
        expect(levels.level.findIndex((v, i) => v < was[i]!)).toBe(-1);
        was = levels.level.slice();
      }
      expect(levels.level.every((v) => v === 3)).toBe(true);
    },
  );

  it('goes by the distance and the opening of the camera, and small trees change sooner', () => {
    const { m, levels } = wood();
    let [small, large] = [0, 0];
    for (let at = 100; at < 900; at += 50) {
      const l = wood().levels;
      l.update(at, 10, 500, DT);
      for (let i = 0; i < N; i++) {
        const d = off(m, i, at, 10, 500);
        if (d < 65 || d > 80) continue;
        if (m[i * 16 + 5]! < 10 && ++small) expect(l.level[i]).toBeGreaterThan(0);
        if (m[i * 16 + 5]! > 18 && ++large) expect(l.level[i]).toBe(0);
      }
    }
    expect(Math.min(small, large)).toBeGreaterThan(5);
    levels.update(500, 10, 500, DT);
    const wide = wood().levels;
    wide.update(500, 10, 500, DT, 0.2); // a long lens
    expect(wide.level.reduce((a, b) => a + b)).toBeLessThan(levels.level.reduce((a, b) => a + b));
  });

  it('goes on where it was when the tile is made anew', () => {
    const [a, b] = [wood(), wood()];
    stay(a.levels, 300, 10, 300, 1);
    stay(a.levels, 330, 10, 300, 0.5);
    b.levels.adopt(a.levels);
    expect(b.levels.level).toEqual(a.levels.level);
    expect(b.c).toEqual(a.c);
  });
});

describe('trees in squares', () => {
  const cam = new THREE.PerspectiveCamera(45, 16 / 9, 1, 5000);
  const place = (m: ArrayLike<number>, i: number): string =>
    [m[i * 16 + 12], m[i * 16 + 13], m[i * 16 + 14]].join();
  const placesOf = (meshes: THREE.Object3D[]): string[] =>
    (meshes as THREE.InstancedMesh[]).filter((q) => q.visible).flatMap((q) => [...Array(q.count).keys()].map((i) => place(q.instanceMatrix.array, i))); // prettier-ignore

  it('every tree in the picture is drawn by exactly the models it is between, wherever the camera goes', () => {
    const { m, c, starts, levels } = wood();
    const models = ([0, 1, 2] as const).map((k) => new NearTreeSquares(new THREE.BufferGeometry(), m, c, levels, new THREE.Material(), k, `m${k}`)); // prettier-ignore
    const far = new FarTreeSquares(new THREE.BufferGeometry(), m, c, starts.far, new THREE.Material());
    const sight = new TreeSight();
    const frustum = new THREE.Frustum();
    const at = new THREE.Vector3();
    let most = 0;
    for (let f = 0; f < 60; f++) {
      cam.position.set(480 + f * 4, 20 + f * 3, 510);
      cam.lookAt(480 + 100 * Math.cos(f / 3), 0, 510 + 100 * Math.sin(f / 3));
      sight.look(cam);
      const p = cam.position;
      levels.update(p.x, p.y, p.z, 0.1);
      const drawn = models.map((q) => (q.update(p.x, p.y, p.z, sight), new Set(placesOf(q.root.children.slice(1))))); // prettier-ignore
      far.update(p.x, p.y, p.z, 2000, levels);
      most = Math.max(most, drawn.reduce((s, d) => s + d.size, 0)); // prettier-ignore
      frustum.setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)); // prettier-ignore
      for (let i = 0; i < N; i++) {
        // the number on the card's own list says the same
        expect(levelOf(c[i * 3 + 1]!)).toBeCloseTo(levels.level[i]!, 1);
        drawn.forEach((d, k) => d.has(place(m, i)) && expect(Math.floor(levels.level[i]!)).toBe(k));
        if (levels.level[i]! >= 3) continue;
        at.fromArray(m, i * 16 + 12);
        const high = m[i * 16 + 5]!;
        if (!frustum.intersectsSphere(new THREE.Sphere(at.setY(at.y + high / 2), high / 2))) continue;
        expect(drawn[Math.floor(levels.level[i]!)]!.has(place(m, i)), `picture ${f} tree ${i}`).toBe(true);
      }
    }
    expect(most).toBeLessThan(0.5 * N);
  });

  it('a tree behind the camera is not drawn, but its shadow is', () => {
    const { m, c, levels } = wood();
    const mid = new NearTreeSquares(
      new THREE.BufferGeometry(),
      m,
      c,
      levels,
      new THREE.Material(),
      1,
      'near',
    );
    mid.castShadow = true;
    cam.position.set(500, 20, 500);
    cam.lookAt(900, 0, 500);
    const sight = new TreeSight();
    sight.look(cam);
    levels.update(500, 20, 500, DT);
    mid.update(500, 20, 500, sight);
    const all = mid.root.children.slice(1) as THREE.InstancedMesh[];
    const shades = all.filter((q) => q.castShadow);
    const drawn = placesOf(all);
    expect(drawn.length).toBeGreaterThan(0);
    expect(drawn.every((p) => Number(p.split(',')[0]) > 465)).toBe(true);
    const shadow = (when: 'onBeforeShadow' | 'onAfterShadow'): void =>
      shades.forEach((q) => (q[when] as unknown as () => void)());
    shadow('onBeforeShadow');
    const casting = new Set(placesOf(shades));
    shadow('onAfterShadow');
    expect(placesOf(shades)).toHaveLength(0);
    levels.level.forEach((v, i) => expect(casting.has(place(m, i))).toBe(v < 2));
    mid.castShadow = false;
    expect(shades.every((q) => !q.visible)).toBe(true);
  });

  it('the cards stand in every square up to the draw distance', () => {
    const { m, c, starts, levels } = wood();
    const far = new FarTreeSquares(new THREE.BufferGeometry(), m, c, starts.far, new THREE.Material());
    const meshes = far.root.children as THREE.InstancedMesh[];
    expect(meshes.reduce((s, q) => s + q.count, 0)).toBe(N);
    far.update(-900, 2, 100, 1300, levels);
    const drawn = new Set(placesOf(meshes));
    for (let i = 0; i < N; i++) if (off(m, i, -900, 2, 100) < 1300) expect(drawn.has(place(m, i))).toBe(true);
    far.update(-900, 2, 100, 600, levels);
    expect(meshes.every((q) => !q.visible)).toBe(true);
    expect(TREE_REACH).toBeLessThan(400);
  });
});
