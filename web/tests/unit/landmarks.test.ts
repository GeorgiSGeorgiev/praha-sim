import { describe, expect, it } from 'vitest';
import { BFLAG } from '../../src/data/tile';
import { frame, Geom, type Rgb } from '../../src/render/landmarks/geom';
import { buildLandmark } from '../../src/render/landmarks/generators/index';
import type { Landmark } from '../../src/render/landmarks/types';
import { clipsFrom, landmarkFinish } from '../../src/render/worker/landmark-clip';
import { Out } from '../../src/render/worker/mesh-out';

const GREY: Rgb = [0.5, 0.5, 0.5];

/** Every normal points away from the vertical axis through (cx, cz), or up at the top. */
function outward(g: Geom, cx: number, cz: number): boolean {
  const geo = g.build();
  const p = geo.getAttribute('position');
  const n = geo.getAttribute('normal');
  for (let t = 0; t < p.count; t += 3) {
    const mx = (p.getX(t) + p.getX(t + 1) + p.getX(t + 2)) / 3 - cx;
    const mz = (p.getZ(t) + p.getZ(t + 1) + p.getZ(t + 2)) / 3 - cz;
    const dot = n.getX(t) * mx + n.getZ(t) * mz;
    if (dot < -1e-6 || (Math.abs(mx) + Math.abs(mz) < 1e-6 && n.getY(t) < 0)) return false;
  }
  return true;
}

describe('landmark geometry', () => {
  it('winds prisms, pyramids and domes outward for any azimuth', () => {
    for (const az of [0, 37, 90, 200]) {
      const g = new Geom();
      const f = frame(10, -5, az);
      g.lathe(
        f,
        8,
        6,
        6,
        [
          [1, 0],
          [1, 10],
          [0, 15],
        ],
        GREY,
      );
      g.lathe(
        f,
        4,
        8,
        4,
        [
          [1, 20],
          [1, 22],
        ],
        GREY,
      );
      expect(outward(g, 10, -5)).toBe(true);
    }
  });

  it('places the front of a frame along its compass bearing', () => {
    const east = frame(0, 0, 90);
    expect(east.fx).toBeCloseTo(1);
    expect(east.fz).toBeCloseTo(0);
    const north = frame(0, 0, 0);
    expect(north.fz).toBeCloseTo(-1); // scene z = -north
  });

  it('builds every kind without degenerate output', () => {
    const base: Omit<Landmark, 'kind' | 'parts'> = {
      id: 't',
      name: null,
      x: 0,
      z: 0,
      ground: 200,
      height: 60,
      colours: {},
      materials: {},
      window: null,
      estimate: true,
      pick: [1, 0, 0],
    };
    const part = {
      x: 0,
      z: 0,
      y0: 200,
      plan: 'square',
      w: 10,
      d: 10,
      az: 30,
      roof: 'spire',
      bodyTop: 40,
      roofTop: 60,
      turrets: 4,
      gallery: 38,
      passage: [5, 7] as [number, number],
    };
    for (const kind of [
      'lattice-tower',
      'gate-tower',
      'church-towers',
      'dome-building',
      'tv-tower',
      'dancing-house',
    ]) {
      const G = { main: new Geom(), near: new Geom(), far: new Geom() };
      buildLandmark(G, {
        ...base,
        kind,
        parts: [
          {
            ...part,
            plan: kind === 'lattice-tower' ? 'octagon' : 'square',
            role: kind === 'tv-tower' ? 'tube' : 'fred',
          },
          // (the Dancing House is drawn as a pair)
          ...(kind === 'dancing-house' ? [{ ...part, x: 12, role: 'ginger' }] : []),
        ],
      });
      const g = G.main;
      expect(g.triangles + G.near.triangles).toBeGreaterThan(20);
      const pos = g.build().getAttribute('position');
      for (let i = 0; i < pos.count; i++) expect(Number.isFinite(pos.getY(i))).toBe(true);
    }
  });
});

describe('landmark clipping in the worker', () => {
  function square(o: Out, y: number): void {
    const v = o.vcount;
    for (const [x, z] of [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ])
      o.vert(x!, y, z!, 0, 1, 0, 0, 0, 0, 1);
    o.tri(v, v + 1, v + 2);
    o.tri(v, v + 2, v + 3);
  }

  it('drops a hidden building and clips faces inside a circle above its base', () => {
    const clips = clipsFrom(new Float64Array([7, 1000.5, 2000.5, 2, 230, 1.5, 1.5, 0, 4, 1e9]));
    const o = new Out();
    square(o, 10); // at absolute 210: below the clip base, kept
    square(o, 40); // at 240, inside the circle: dropped
    landmarkFinish(o, 0, BFLAG.landmarkClip, 7, clips, 1, 2, 200);
    expect(o.idx.length).toBe(6);
    landmarkFinish(o, 0, BFLAG.landmarkHide, 7, clips, 1, 2, 200);
    expect(o.idx.length).toBe(0);
  });

  it('keeps a large roof face whose centre is in the circle but whose corners are not (no hole)', () => {
    const clips = clipsFrom(new Float64Array([7, 1000.5, 2000.5, 2, 230, 1.5, 1.5, 0, 4, 1e9]));
    const o = new Out();
    const v = o.vcount;
    for (const [x, z] of [
      [-20, -20],
      [21, 0],
      [0, 21],
    ])
      o.vert(x!, 40, z!, 0, 1, 0, 0, 0, 0, 1);
    o.tri(v, v + 1, v + 2); // centroid (0.33, 0.33): inside the circle at (0.5, 0.5)
    landmarkFinish(o, 0, BFLAG.landmarkClip, 7, clips, 1, 2, 200);
    expect(o.idx.length).toBe(3);
  });

  it('keeps the roof around the foot of a tower: only faces inside its own plan go', () => {
    // a 4 m square tower at (1005, 2005); its clip circle (r 4) is wider than its plan
    const clips = clipsFrom(new Float64Array([7, 1005, 2005, 4, 230, 2, 2, 0, 4, 1e9]));
    const o = new Out();
    const tri = (pts: [number, number][]) => {
      const v = o.vcount;
      for (const [x, z] of pts) o.vert(x, 40, z, 0, 1, 0, 0, 0, 0, 1);
      o.tri(v, v + 1, v + 2);
    };
    tri([
      [4, 4],
      [6, 4],
      [5, 6],
    ]); // inside the tower plan: dropped
    tri([
      [7.8, 4],
      [8.3, 4],
      [8, 6],
    ]); // in the circle but beside the tower: kept (it was a hole before)
    landmarkFinish(o, 0, BFLAG.landmarkClip, 7, clips, 1, 2, 200);
    expect(o.idx.length).toBe(3);
  });

  it('keeps faces above the tower top (a taller building dome over a smaller model)', () => {
    const clips = clipsFrom(new Float64Array([7, 1005, 2005, 4, 230, 2, 2, 0, 4, 235]));
    const o = new Out();
    const v = o.vcount;
    for (const [x, z] of [
      [4.5, 4.5],
      [5.5, 4.5],
      [5, 5.5],
    ])
      o.vert(x!, 40, z!, 0, 1, 0, 0, 0, 0, 1); // at 240, above the model's top at 235
    o.tri(v, v + 1, v + 2);
    landmarkFinish(o, 0, BFLAG.landmarkClip, 7, clips, 1, 2, 200);
    expect(o.idx.length).toBe(3);
  });

  it('keeps walls standing on the tower roof but drops the tower walls under its top', () => {
    // clip top 235 (a model top of 234.5): a wall from 234.4 up belongs to a taller block beside it
    const clips = clipsFrom(new Float64Array([7, 1005, 2005, 4, 230, 2, 2, 0, 4, 235]));
    const o = new Out();
    const wall = (y0: number, y1: number) => {
      const v = o.vcount;
      for (const [x, y] of [
        [4.5, y0],
        [5.5, y0],
        [5.5, y1],
      ])
        o.vert(x!, y! - 200, 5, 0, 0, 1, 0, 0, 0, 1);
      o.tri(v, v + 1, v + 2);
    };
    wall(231, 234.4); // the IPR tower's own wall: dropped
    wall(234.4, 237); // the step up to the taller block: kept
    landmarkFinish(o, 0, BFLAG.landmarkClip, 7, clips, 1, 2, 200);
    expect(o.idx.length).toBe(3);
    expect(o.pos.data[3 * o.idx.data[0]! + 1]! + 200).toBeCloseTo(234.4);
  });

  it('tests octagonal and round plans by their own shape', () => {
    for (const sides of [8, 0]) {
      const clips = clipsFrom(new Float64Array([7, 1005, 2005, 6, 230, 2, 2, 22.5, sides, 1e9]));
      const o = new Out();
      const v = o.vcount;
      for (const [x, z] of [
        [7.3, 7.3],
        [7.4, 7.3],
        [7.3, 7.4],
      ])
        o.vert(x!, 40, z!, 0, 1, 0, 0, 0, 0, 1); // 3.3 m out on the diagonal: outside both plans
      o.tri(v, v + 1, v + 2);
      landmarkFinish(o, 0, BFLAG.landmarkClip, 7, clips, 1, 2, 200);
      expect(o.idx.length).toBe(3);
    }
  });
});
