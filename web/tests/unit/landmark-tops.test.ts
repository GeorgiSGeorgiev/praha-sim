// Church tops (user 2026-12-23): every roof form closes the tower and reaches its height, the last stage
// gets walls when a tier is painted on it, and party walls behind a landmark stay.
import { describe, expect, it } from 'vitest';
import { BFLAG, type Tile } from '../../src/data/tile';
import { Geom } from '../../src/render/landmarks/geom';
import { buildLandmark } from '../../src/render/landmarks/generators/index';
import type { Landmark, LandmarkPart } from '../../src/render/landmarks/types';
import { partyTops } from '../../src/render/worker/party';

const base = { type: 'tower', x: 0, z: 0, y0: 200, plan: 'square', w: 6, d: 6, az: 0, openings: 'none' };

function build(part: object): Geom {
  const lm = {
    id: 't',
    kind: 'church',
    name: null,
    x: 0,
    z: 0,
    ground: 200,
    height: null,
    colours: { wall: '#c8bea6', roof: '#556b5a', trim: '#e0d8c4' },
    materials: {},
    window: null,
    estimate: true,
    parts: [part as LandmarkPart],
    pick: [1, 0, 0],
  } as Landmark;
  const G = { main: new Geom(), near: new Geom(), far: new Geom() };
  buildLandmark(G, lm);
  return G.main;
}

/** Highest y and the widest |x| or |z| between two heights. */
function extent(g: Geom, lo: number, hi: number): { top: number; wide: number } {
  const p = g.build().getAttribute('position');
  let [top, wide] = [-Infinity, 0];
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    expect(Number.isFinite(y)).toBe(true);
    top = Math.max(top, y);
    if (y > lo && y < hi) wide = Math.max(wide, Math.abs(p.getX(i)), Math.abs(p.getZ(i)));
  }
  return { top, wide };
}

describe('church tops', () => {
  it.each(['orb', 'lantern-onion', 'square-lantern', 'tile-cone', 'square-dome', 'flared'])(
    '%s starts on the walls and ends at its own height',
    (roof) => {
      const { top, wide } = extent(build({ ...base, roof, bodyTop: 25, roofTop: 35 }), 225.2, 236);
      expect(top).toBeGreaterThan(233);
      expect(top).toBeLessThan(236.5);
      expect(wide).toBeGreaterThan(0.8);
      expect(wide).toBeLessThan(4.6);
    },
  );

  it('the last stage has walls of its own under the roof when a tier is painted on it', () => {
    const stages = [
      [4, 6, 20, 26],
      [8, 5, 26, 33],
    ];
    const tier = { from: 27, to: 32, kind: 'arch', w: 1, h: 3, sill: 1 };
    const p = { ...base, roof: 'spire', bodyTop: 20, roofTop: 45, stages };
    // half way up a spire from 26 m it is slim; with walls the stage keeps its width up to 33 m
    const walled = extent(build({ ...p, tiers: [tier] }), 232.4, 233.2).wide;
    expect(walled).toBeGreaterThan(2.4);
    expect(extent(build({ ...p, tiers: [{ ...tier, from: 21, to: 25 }] }), 230, 232).wide).toBeLessThan(2.4);
  });
});

describe('party walls', () => {
  const tile = (flags: number): Tile =>
    ({
      buildings: {
        count: 2,
        rings: new Uint8Array([1, 1]),
        ringVerts: new Uint16Array([4, 4]),
        roofMin: new Uint16Array([1500, 1000]),
        flags: new Uint8Array([flags, 0]),
        // two squares sharing the edge x = 10
        xz: new Uint16Array([0, 0, 10, 0, 10, 10, 0, 10, 10, 0, 20, 0, 20, 10, 10, 10]),
      },
    }) as unknown as Tile;

  it('a neighbour hides the wall up to its eave, one that a landmark replaces does not', () => {
    expect(partyTops(tile(0))[7]).toBe(15);
    expect(partyTops(tile(BFLAG.landmarkHide))[7]).toBe(-Infinity);
    expect(partyTops(tile(BFLAG.landmarkClip))[7]).toBe(-Infinity);
    expect(partyTops(tile(BFLAG.landmarkHide))[1]).toBe(10); // the other way round nothing changes
  });
});
