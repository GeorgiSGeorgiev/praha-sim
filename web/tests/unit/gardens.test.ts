import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { alongTerrain, AreaMesh, clip, lifter } from '../../src/render/gardens/area-mesh';
import { growth } from '../../src/render/gardens/growth';
import { THING } from '../../src/render/gardens/thing-kinds';
import {
  bodyBox,
  borrow,
  Boxes,
  farBox,
  layFar,
  layNear,
  release,
  stretches,
} from '../../src/render/gardens/fence-mesh';
import { shrubGeometry } from '../../src/render/gardens/shrub-look';
import { thingGeometry } from '../../src/render/gardens/thing-models';
import { AREA, FENCE, GATE, type GardenSquare } from '../../src/render/gardens/style';

const area = (p: readonly number[]): number => {
  let a = 0;
  for (let i = 0; i < p.length; i += 2) {
    const j = (i + 2) % p.length;
    a += p[i]! * p[j + 1]! - p[j]! * p[i + 1]!;
  }
  return Math.abs(a) / 2;
};
const square = (runs: number[][]): GardenSquare => ({
  version: 1,
  x: 500,
  z: -500,
  runs,
  areas: [],
  things: [],
});
const parts = (): { solid: Boxes; open: Boxes; posts: Boxes } => ({
  solid: new Boxes(),
  open: new Boxes(),
  posts: new Boxes(),
});

describe('garden surfaces', () => {
  it('cuts a polygon along the ground and loses nothing', () => {
    const p = [1, 1, 23, 2, 19, 17, 3, 14];
    expect(area(clip(p, 1, 0, 10)) + area(clip(p, -1, 0, -10))).toBeCloseTo(area(p));
    const got: number[][] = [];
    alongTerrain(p, 5, (q) => got.push(q));
    expect(got.reduce((s, q) => s + area(q), 0)).toBeCloseTo(area(p));
    // each piece lies in one half of one cell
    for (const q of got) {
      const xs = q.filter((_, i) => i % 2 === 0);
      expect(Math.max(...xs) - Math.min(...xs)).toBeLessThanOrEqual(5.0001);
    }
  });

  it('lies on a slope, facing up, and leaves holes open', () => {
    const m = new AreaMesh();
    const ring = [0, 0, 10, 0, 10, 10, 0, 10];
    const hole = [4, 4, 6, 4, 6, 6, 4, 6];
    expect(m.add({ kind: 0, height: 0, tone: 1, rings: [ring, hole] }, 5, (x) => 200 + 0.1 * x)).toBe(true);
    const g = m.mesh(null as never, 0)!.geometry;
    const [p, n] = [g.getAttribute('position'), g.getAttribute('normal')];
    let a = 0;
    for (let i = 0; i < p.count; i += 3) {
      expect(p.getY(i)).toBeCloseTo(200.035 + 0.1 * p.getX(i), 3);
      expect(n.getY(i)).toBeGreaterThan(0.9);
      a += area([0, 1, 2].flatMap((k) => [p.getX(i + k), p.getZ(i + k)]));
    }
    expect(a).toBeCloseTo(96, 1);
    expect(new AreaMesh().add({ kind: 0, height: 0, tone: 1, rings: [ring] }, 5, () => NaN)).toBe(false);
  });
});

describe('garden fences', () => {
  // 10 m along x, then 5 m along z, from (510, -490)
  const run = (style: number): number[] => [style, 150, 3, 1, 1000, 1000, 1000, 0, 0, 500];

  it('reads runs as steps from the corner', () => {
    const s = stretches(square([run(FENCE.plank)]));
    expect(s.map((r) => r.slice(0, 5))).toEqual([
      [510, -490, 520, -490, 0],
      [520, -490, 520, -485, 10],
    ]);
    expect(s.map((r) => r[8])).toEqual([0, 1]);
  });

  it('closes at corners: one post there, posts at both ends', () => {
    const out = parts();
    expect(layNear(stretches(square([run(FENCE.plank)])), () => 200, out)).toBe(true);
    expect(out.solid.count).toBe(6); // 4 + 2 pieces of about 2.4 m
    expect(out.posts.count).toBe(7);
  });

  it('steps down a slope over a foot that follows the ground', () => {
    const out = parts();
    layNear(stretches(square([run(FENCE.pillarBars)])), (x) => 200 - 0.1 * (x - 510), out);
    expect(out.open.count).toBe(out.solid.count); // each piece of bars has its foot
    for (let i = 0; i < out.open.rows.length; i += 12)
      expect(out.open.rows[i + 6]).toBeCloseTo(out.open.rows[i + 7]!);
    expect(out.solid.rows[4]).not.toBeCloseTo(out.solid.rows[5]!);
  });

  it('hangs a gate in one piece and waits for the ground', () => {
    const out = parts();
    layNear(stretches(square([[FENCE.pillarPlank + GATE, 160, 3, 1, 1000, 1000, 350, 0]])), () => 200, out);
    expect([out.solid.count, out.posts.count]).toEqual([1, 2]);
    expect(layNear(stretches(square([run(0)])), () => NaN, parts())).toBe(false);
  });

  it('is simple far away: long bands, of open fences only the foot', () => {
    const b = new Boxes();
    layFar(stretches(square([run(FENCE.wall), run(FENCE.mesh), run(FENCE.bars)])), () => 200, b);
    expect(b.count).toBe(4);
  });
});

describe('shared shapes', () => {
  it('stay on the graphics card when one mesh that borrows them is freed', () => {
    const shape = new THREE.BoxGeometry();
    const g = new THREE.BufferGeometry();
    borrow(g, shape, ['position', 'normal']);
    g.setAttribute('own', new THREE.Float32BufferAttribute([1], 1));
    let left: string[] = [];
    g.addEventListener('dispose', () => (left = Object.keys(g.attributes)));
    release(g);
    expect(left).toEqual(['own']); // three.js deletes the buffers of what is left at this moment
    expect(shape.getAttribute('position').count).toBe(24);
  });
});

describe('what grows along the fences', () => {
  it('stands on the pavement, not under it', () => {
    const ring = [0, 0, 10, 0, 10, 10, 0, 10];
    const hole = [4, 4, 6, 4, 6, 6, 4, 6];
    const up = lifter([{ kind: AREA.pavement, height: 0, tone: 0, rings: [ring, hole] }]);
    expect(up(2, 2)).toBeGreaterThan(0.2);
    expect([up(5, 5), up(12, 5)]).toEqual([0, 0]);
  });

  const row = (kind: number, high: number): number[][] =>
    growth([[0, 0, 200, 0, 0, kind, high, 0, 1] as const]);

  it('is the same every time, close to the fence, and leaves gates free', () => {
    const got = row(FENCE.wall, 2);
    expect(got).toEqual(row(FENCE.wall, 2));
    expect(got.filter((t) => t[0] === THING.weed).length).toBeGreaterThan(25);
    for (const t of got) expect(Math.abs(t[2]!)).toBeLessThan(0.4);
    expect(row(FENCE.wall + GATE, 2)).toEqual([]);
  });

  it('grows as much along a fence of short pieces', () => {
    const pieces = Array.from({ length: 200 }, (_, k) => [k, 0, k + 1, 0, k, FENCE.bars, 1.5, 0, 0] as const);
    // (one on a joint may round either way)
    expect(Math.abs(growth(pieces).length - row(FENCE.bars, 1.5).length)).toBeLessThanOrEqual(2);
  });

  it('ivy climbs solid fences only', () => {
    const ivy = (kind: number, high: number): number =>
      row(kind, high).filter((t) => t[0] === THING.climber).length;
    expect(ivy(FENCE.wall, 2)).toBeGreaterThan(0);
    expect(ivy(FENCE.mesh, 2)).toBe(0);
    expect(ivy(FENCE.wall, 0.5)).toBe(0);
  });
});

describe('the shapes of the gardens', () => {
  const shapes = [bodyBox, farBox, shrubGeometry(0), shrubGeometry(1), shrubGeometry(2)].concat(
    [THING.table, THING.car].map((k) => thingGeometry(k)!),
  );

  // (what is all flat facets, like the clump of a shrub, has none to share)
  it('share the corners of their faces', () => {
    for (const g of shapes) expect(g.getAttribute('position').count).toBeLessThan(0.8 * g.index!.count);
  });

  it('a shrub far away takes few corners', () => {
    const g = thingGeometry(THING.shrub)!;
    expect(g.index!.count / 3).toBe(140);
    expect(g.getAttribute('position').count).toBe(78);
  });

  it('are left whole when a mesh that borrowed one goes', () => {
    const g = new THREE.BufferGeometry();
    borrow(g, bodyBox, ['position', 'normal']);
    expect(g.index).toBe(bodyBox.index);
    release(g);
    expect(g.index).toBeNull();
    expect(bodyBox.index!.count).toBe(30);
  });
});
