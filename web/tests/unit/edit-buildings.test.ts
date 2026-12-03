import { describe, expect, it } from 'vitest';
import { FACADE_BYTES, QMARGIN, QSCALE, type TileBuildings } from '../../src/data/tile';
import { applyBuildings, sanitize } from '../../src/edits/model';
import { passagesOf, type Opening, type Tunnel } from '../../src/render/worker/passage';

const q = (m: number) => Math.round((m + QMARGIN) * QSCALE);

/** One building with a 20 × 10 m footprint at tile metres (100..120, 100..110). */
function box(): TileBuildings {
  const facade = new Uint8Array(FACADE_BYTES);
  facade[0] = 5; // historicist
  facade[7] = 4; // floors
  facade[27] = 1; // cornice
  return {
    count: 1,
    id: Uint32Array.from([9]),
    flags: new Uint8Array(1),
    roofShape: new Uint8Array(1),
    useClass: new Uint8Array(1),
    floors: Uint8Array.from([4]),
    population: new Uint16Array(1),
    flats: new Uint16Array(1),
    wallBottom: Uint16Array.from([0]),
    roofMin: Uint16Array.from([1400]),
    eave: Uint16Array.from([1400]),
    ridge: Uint16Array.from([1400]),
    rings: Uint16Array.from([1]),
    hole: new Uint8Array(1),
    ringVerts: Uint16Array.from([4]),
    xz: Uint16Array.from([q(100), q(100), q(120), q(100), q(120), q(110), q(100), q(110)]),
    faces: Uint16Array.from([0]),
    faceRings: new Uint16Array(0),
    faceRingVerts: new Uint16Array(0),
    faceXzy: new Uint16Array(0),
    facade,
    edges: new Uint8Array(0),
  };
}

describe('building edits: look and passages', () => {
  it('a look edit sets the style bytes, not floors or seed', () => {
    const B = box();
    applyBuildings(B, { '9': { f: { 0: 12, 27: 16 + 128, 7: 30, 28: 99 } } });
    expect(B.facade[0]).toBe(12);
    expect(B.facade[27]).toBe(144);
    expect(B.facade[7]).toBe(4); // floors follow the real height
    expect(B.facade[28]).toBe(0); // seed kept
  });

  it('a taller building gets more storeys', () => {
    const B = box();
    applyBuildings(B, { '9': { h: 1.5 } });
    expect(B.facade[7]).toBe(6);
    expect(B.eave[0]).toBe(2100);
  });

  it('a passage opens both walls it crosses and makes a tunnel between them', () => {
    const B = box();
    const open: Opening[] = [];
    const tunnels: Tunnel[] = [];
    // from the south wall (z = 100) north through the building, 3 m wide, 4 m high
    passagesOf(B, 0, 0, 0, [{ x: 110, z: 101, dx: 0, dz: 1, w: 3, h: 4 }], open, tunnels);
    expect(open.map((o) => o.v).sort()).toEqual([0, 2]); // edges 0 (south) and 2 (north)
    const south = open.find((o) => o.v === 0)!;
    expect(south.s0).toBeCloseTo(8.5);
    expect(south.s1).toBeCloseTo(11.5);
    expect(tunnels).toHaveLength(1);
    expect(tunnels[0]!.az).toBeCloseTo(100);
    expect(tunnels[0]!.bz).toBeCloseTo(110);
    // a passage outside the footprint does nothing
    passagesOf(B, 0, 0, 0, [{ x: 150, z: 101, dx: 0, dz: 1, w: 3, h: 4 }], open, tunnels);
    expect(open).toHaveLength(0);
  });

  it('passages and paintings load from a document, bad ones are dropped', () => {
    const e = sanitize({
      v: 1,
      terrain: [],
      buildings: {},
      passages: [
        { x: 1, z: 2, a: 0, w: 3, h: 4 },
        { x: 1, z: 2, a: 0, w: 0.1, h: 4 },
      ],
      art: [{ x: 0, y: 5, z: 0, a: 1, w: 2, h: 3, img: 4, shape: 9, fr: 1 }, { x: 'a' }],
    });
    expect(e.passages).toHaveLength(1);
    expect(e.art).toHaveLength(1);
    expect(e.art[0]!.shape).toBe(4); // clamped to the known shapes
  });
});
