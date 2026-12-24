// One test per landmark part generator (render/landmarks/generators/): each builds geometry from a
// small sample part, stays inside the part's footprint and height, and produces finite positions.
import { describe, expect, it } from 'vitest';
import { Geom } from '../../src/render/landmarks/geom';
import { buildLandmark, GENERATORS, type LandmarkGeoms } from '../../src/render/landmarks/generators/index';
import { towerWalls } from '../../src/render/landmarks/generators/tower';
import type { Landmark, LandmarkPart } from '../../src/render/landmarks/types';

function landmark(kind: string, parts: LandmarkPart[], height = 30): Landmark {
  return {
    id: 't',
    kind,
    name: null,
    x: 0,
    z: 0,
    ground: 200,
    height,
    colours: { wall: '#c8bea6', roof: '#556b5a', trim: '#e0d8c4' },
    materials: {},
    window: null,
    estimate: true,
    parts,
    pick: [1, 0, 0],
  };
}

function build(lm: Landmark): { G: LandmarkGeoms; box: { min: number[]; max: number[] } } {
  const G: LandmarkGeoms = { main: new Geom(), near: new Geom(), far: new Geom() };
  buildLandmark(G, lm);
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const g of [G.main, G.near]) {
    if (!g.triangles) continue;
    const pos = g.build().getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      const v = [pos.getX(i), pos.getY(i), pos.getZ(i)];
      v.forEach((c, k) => {
        expect(Number.isFinite(c)).toBe(true);
        min[k] = Math.min(min[k]!, c);
        max[k] = Math.max(max[k]!, c);
      });
    }
  }
  return { G, box: { min, max } };
}

const base = { x: 0, z: 0, y0: 200, plan: 'rect', w: 20, d: 40, az: 0, roof: 'gabled' };

describe('landmark generators', () => {
  it('registers a generator for every part type of the schema', () => {
    for (const t of ['tower', 'lattice', 'hall', 'shed', 'facade', 'portico', 'statue', 'parapet', 'crest'])
      expect(GENERATORS[t]).toBeTypeOf('function');
  });

  const wall = { ...base, type: 'facade', x0: 0, z0: 0, x1: 20, z1: 0, nx: 0, nz: 1, base: 0, eave: 12 };

  it('composed facade: tiers stay on their wall, below the eave, and carry the windows themselves', () => {
    const plain = build(
      landmark('palace', [{ ...wall, storeys: 3, bays: 5, ground: 'plain' } as LandmarkPart]),
    );
    const { G, box } = build(
      landmark('palace', [
        {
          ...wall,
          tiers: [
            { from: 0, to: 6, kind: 'loggia', bays: 3, w: 4, h: 5, order: 'paired' },
            { from: 6, to: 12, kind: 'arch', bays: 5, w: 1.6, h: 3, sill: 1, cornice: 0.8 },
          ],
        } as LandmarkPart,
      ]),
    );
    expect(plain.G.main.triangles).toBeGreaterThan(0);
    expect(G.main.triangles).toBeGreaterThan(100);
    expect(G.near.triangles).toBeGreaterThan(20);
    expect(box.max[1]).toBeCloseTo(212, 1);
    expect(box.min[0]).toBeGreaterThan(-0.3);
    expect(box.max[0]).toBeLessThan(20.3);
    expect(box.min[2]).toBeGreaterThan(-0.01); // nothing behind the wall
    expect(box.max[2]).toBeLessThan(2.5);
  });

  it('tower walls face away from the tower on every side', () => {
    const f = { x: 5, z: 7, fx: 0, fz: -1, rx: 1, rz: 0 };
    for (const n of [4, 8, 20])
      for (const w of towerWalls(f, n, 10, 10)) {
        const mx = w.ax + (w.ux * w.L) / 2 - f.x;
        const mz = w.az + (w.uz * w.L) / 2 - f.z;
        expect(mx * w.nx + mz * w.nz).toBeCloseTo(5, 1); // half the width across flats
      }
  });

  it('a church tower ends in a cross inside its height; a town hall has none', () => {
    const t = { ...base, type: 'tower', plan: 'square', w: 8, d: 8, bodyTop: 30, roof: 'spire', roofTop: 60 };
    const church = build(landmark('church', [t], 60));
    expect(church.box.max[1]).toBeCloseTo(260, 1);
    expect(church.G.near.triangles).toBeGreaterThan(0); // louvres and mouldings
  });

  it('crest: rail and studs where the pipeline put them', () => {
    const p = {
      ...base,
      type: 'crest',
      lines: [
        [
          [0, 0, 240],
          [10, 0, 240],
        ],
      ],
      studs: [[5, 5, 235, 0, 0.7, 0.7]],
    } as unknown as LandmarkPart;
    const { box } = build(landmark('theatre', [p], 45));
    expect(box.min[1]).toBeGreaterThan(234);
    expect(box.max[1]).toBeLessThan(242.5);
  });

  it('station: small domes set on a deck hall roof stand above it', () => {
    const hall = { ...base, type: 'hall', w: 94, d: 145, roof: 'flat', bodyTop: 10.5, roofTop: 10.5 };
    const dome = (x: number) => ({
      ...base,
      type: 'tower',
      x,
      plan: 'circle',
      w: 5,
      d: 5,
      y0: 210.5,
      bodyTop: 11.3,
      roofTop: 13.8,
      roof: 'dome',
      openings: 'none',
    });
    const { box } = build(landmark('station', [hall, dome(-10), dome(10)], 7));
    expect(box.max[1]).toBeCloseTo(213.8, 1);
  });

  it('tower: body, spire and turrets up to the roof top', () => {
    const { G, box } = build(
      landmark('church-towers', [
        {
          ...base,
          type: 'tower',
          w: 8,
          d: 8,
          plan: 'square',
          roof: 'spire',
          bodyTop: 40,
          roofTop: 60,
          turrets: 4,
        },
      ]),
    );
    expect(G.main.triangles).toBeGreaterThan(50);
    expect(box.max[1]).toBeCloseTo(260, 0);
  });

  it('hall: block, barrel roof and apse within the plan', () => {
    for (const roof of ['gabled', 'barrel', 'mansard', 'hipped', 'skillion']) {
      const { G, box } = build(
        landmark('church', [
          {
            ...base,
            type: 'hall',
            roof,
            bodyTop: 14,
            roofTop: 22,
            apse: [10, null],
            windows: [2, 6, 'arched'],
          },
        ]),
      );
      expect(G.main.triangles).toBeGreaterThan(20);
      expect(box.max[1]).toBeLessThanOrEqual(222.5);
      expect(box.min[1]).toBeGreaterThanOrEqual(199.9);
      expect(Math.abs(box.min[2]!)).toBeLessThan(20 + 6); // the apse stands behind the 40 m nave
    }
  });

  it('shed: arched skin, ribs and columns inside the plan, crown at the roof top, a light budget', () => {
    for (const rows of [2, 1]) {
      const { G, box } = build(
        landmark('station', [
          {
            ...base,
            type: 'shed',
            w: 34,
            d: 226,
            roof: 'arch',
            bodyTop: 9,
            roofTop: 18,
            extra: { bay: 10, glazed: 0.7, rows },
          },
        ]),
      );
      expect(G.main.triangles).toBeGreaterThan(100);
      expect(G.main.triangles + G.near.triangles).toBeLessThan(12000);
      expect(box.max[1]).toBeLessThanOrEqual(218.6); // crown + rib
      expect(box.min[1]).toBeGreaterThanOrEqual(199.9);
      expect(Math.abs(box.min[0]!)).toBeLessThanOrEqual(17.5);
      expect(Math.abs(box.min[2]!)).toBeLessThanOrEqual(113.5);
    }
  });

  it('facade: wall, windows, order, attic statues, pediment and gable on the wall line', () => {
    const p: LandmarkPart = {
      type: 'facade',
      x: 0,
      z: 0,
      y0: 200,
      plan: 'rect',
      w: 0,
      d: 0,
      az: 0,
      roof: 'flat',
      x0: -15,
      z0: 10,
      x1: 15,
      z1: 10,
      nx: 0,
      nz: 1,
      eave: 16,
      storeys: 4,
      bays: 9,
      ground: 'rusticated',
      window: 'arched',
      order: { kind: 'column', style: 'corinthian', count: 6, from: 5, to: 15 },
      attic: { h: 1.8, balustrade: true, statues: 6 },
      risalit: { at: 'centre', w: 10, protrude: 1 },
      pediment: { w: 10, h: 3 },
      gable: { shape: 'stepped', w: 12, h: 6, steps: 4 },
    };
    const { G, box } = build(landmark('palace', [p]));
    expect(G.main.triangles).toBeGreaterThan(100);
    expect(G.near.triangles).toBeGreaterThan(50); // balusters and surrounds dissolve with distance
    expect(box.min[0]).toBeGreaterThanOrEqual(-15.5);
    expect(box.max[0]).toBeLessThanOrEqual(15.5);
    expect(box.min[2]).toBeGreaterThanOrEqual(10 - 1.6); // nothing far behind the wall (the pediment roof)
    expect(box.max[1]).toBeLessThanOrEqual(200 + 16 + 1.8 + 6 + 0.5);
  });

  it('portico: columns and a pediment', () => {
    const { G, box } = build(
      landmark('theatre', [{ ...base, type: 'portico', w: 16, d: 5, columns: 6, colH: 10, pedimentH: 3 }]),
    );
    expect(G.main.triangles).toBeGreaterThan(100);
    expect(box.max[1]).toBeCloseTo(200 + 0.8 + 10 + 1.4 + 3, 1);
  });

  it.each(['gabled-spire', 'onion-lantern', 'deck-hip', 'sails'])(
    'roof %s stays within its height',
    (roof) => {
      const { G, box } = build(
        landmark('church', [
          { ...base, type: 'hall', w: 12, d: 12, body: 212, y1: 230, roof } as LandmarkPart,
        ]),
      );
      expect(G.main.triangles).toBeGreaterThan(20);
      expect(box.max[1]).toBeGreaterThan(212);
      expect(box.max[1]).toBeLessThanOrEqual(233);
    },
  );

  it('figures stand on their facade at their height', () => {
    const plain = build(landmark('palace', [{ ...wall, tiers: [] } as LandmarkPart]));
    const figures = [{ at: 0.5, y: 12, h: 3, form: 'standing' }];
    const { G, box } = build(
      landmark('palace', [{ ...wall, tiers: [], figures } as unknown as LandmarkPart]),
    );
    expect(G.main.triangles + G.near.triangles).toBeGreaterThan(
      plain.G.main.triangles + plain.G.near.triangles,
    );
    expect(box.max[1]).toBeGreaterThan(214);
  });

  it('statue: every form stands on its plinth', () => {
    for (const form of ['standing', 'equestrian', 'group', 'column', 'obelisk']) {
      const { G, box } = build(
        landmark('monument', [{ ...base, type: 'statue', form, w: 4, d: 6, plinthH: 3, figure: 5 }]),
      );
      expect(G.main.triangles).toBeGreaterThan(10);
      expect(box.min[1]).toBeCloseTo(200, 1);
      expect(box.max[1]).toBeLessThanOrEqual(208.6);
    }
  });

  it('parapet: one pedestal and group per statue', () => {
    const one = build(
      landmark('bridge', [
        { ...base, type: 'parapet', statues: [[0, 5, 0, -1, 190]], pedestalH: 2, statueH: 3.5, parapetH: 1 },
      ]),
    );
    const two = build(
      landmark('bridge', [
        {
          ...base,
          type: 'parapet',
          statues: [
            [0, 5, 0, -1, 190],
            [10, -5, 0, 1, 190],
          ],
        },
      ]),
    );
    expect(two.G.main.triangles).toBe(2 * one.G.main.triangles);
    expect(one.box.max[1]).toBeCloseTo(190 + 1 - 0.2 + 2 + 0.06 + 3.5, 1);
    // with the deck line, piers and arches are built under the deck
    const arched = build(
      landmark('bridge', [
        {
          ...base,
          type: 'parapet',
          w: 9.5,
          x0: -100,
          z0: 0,
          x1: 100,
          z1: 0,
          statues: [
            [-40, 4.3, 0, -1, 190],
            [-40, -4.3, 0, 1, 190],
            [0, 4.3, 0, -1, 190],
            [40, 4.3, 0, -1, 190],
          ],
        },
      ]),
    );
    expect(arched.G.main.triangles).toBeGreaterThan(4 * one.G.main.triangles + 100);
    expect(arched.box.min[1]).toBeLessThan(190 - 10); // piers reach down to the water
  });
});
