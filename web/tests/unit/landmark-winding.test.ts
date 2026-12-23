// The see-through check itself, and the closed shapes it guards: a wall frame may run either way, and
// every piece painted on it must still face outwards.
import { describe, expect, it } from 'vitest';
import { Geom } from '../../src/render/landmarks/geom';
import { archedBody, wedge } from '../../src/render/landmarks/generators/gate';
import { gable } from '../../src/render/landmarks/generators/facade-crown';
import type { Look } from '../../src/render/landmarks/generators/roofs';
import { block, column, outward, type Wall } from '../../src/render/landmarks/generators/wall';
import type { LandmarkPart } from '../../src/render/landmarks/types';
import { seeThrough, VIEWS } from './landmark-holes/see-through';

const f = { x: 0, z: 0, fx: 0, fz: 1, rx: -1, rz: 0 };
const c: [number, number, number] = [0.5, 0.5, 0.5];
const holes = (g: Geom) => seeThrough([g], 0, 0.5, VIEWS);
const bands = () => ({ main: new Geom(), near: new Geom(), far: new Geom() });
const look = { wall: c, roof: c, trim: c, dark: c } as unknown as Look;
/** A wall to the south, run from the west and from the east. */
const ways: Wall[] = [
  { ax: -5, az: 0, ux: 1, uz: 0, nx: 0, nz: 1, L: 10 },
  { ax: 5, az: 0, ux: -1, uz: 0, nx: 0, nz: 1, L: 10 },
];

describe('see-through check', () => {
  it('finds nothing on a closed box and the missing lid of an open one', () => {
    const shut = new Geom();
    shut.box(f, 6, 6, 0, 8, c);
    expect(holes(shut)).toEqual([]);
    const open = new Geom();
    open.lathe(f, 4, 6, 6, [[1, 0], [1, 8]], c, false); // prettier-ignore
    expect(holes(open).length).toBeGreaterThan(0);
  });
});

describe('landmark pieces face outwards', () => {
  it.each(ways)('blocks and columns on a wall running either way', (w) => {
    const G = bands();
    outward(G, w, () => {
      block(G.main, w, 1, 4, 2, 0, 6, c);
      column(G.main, w, 7, 1, 0, 6, c);
    });
    const front = seeThrough([G.main], 0, 0.5, [[0, 20], [40, 20], [320, 50]]); // prettier-ignore
    expect(front).toEqual([]);
    expect(G.main.mirror).toBe(false);
  });

  it('gate towers with an archway and wedge roofs', () => {
    const g = new Geom();
    archedBody(g, f, 10, 10, 5, 0, 8, 20, c, c);
    wedge(g, f, 12, 12, 19.9, 30, c, false);
    expect(holes(g)).toEqual([]);
  });

  it('a row of gables stands where `at` says, front and back closed', () => {
    const w = ways[0]!;
    const G = bands();
    const p = { gable: { shape: 'stepped', w: 3, h: 4, steps: 4, at: [0.2, 0.8] } } as LandmarkPart;
    outward(G, w, () => gable(G, p, w, 0, look));
    const g = G.main.build();
    g.computeBoundingBox();
    expect(g.boundingBox!.min.x).toBeCloseTo(-4.5);
    expect(g.boundingBox!.max.x).toBeCloseTo(4.5);
    expect(holes(G.main)).toEqual([]);
  });
});
