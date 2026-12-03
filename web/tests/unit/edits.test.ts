import { describe, expect, it } from 'vitest';
import type { TileBuildings } from '../../src/data/tile';
import {
  applyBuildings,
  applyTerrain,
  falloff,
  sanitize,
  strokeHeight,
  strokeTiles,
} from '../../src/edits/model';

function grid(n: number, value: number): Float32Array {
  return new Float32Array((n + 2) * (n + 2)).fill(value);
}

function oneBuilding(id: number): TileBuildings {
  const xz = Uint16Array.from([100, 100, 300, 100, 300, 300, 100, 300]);
  return {
    count: 1,
    id: Uint32Array.from([id]),
    flags: new Uint8Array(1),
    roofShape: new Uint8Array(1),
    useClass: new Uint8Array(1),
    floors: new Uint8Array(1),
    population: new Uint16Array(1),
    flats: new Uint16Array(1),
    wallBottom: Uint16Array.from([100]),
    roofMin: Uint16Array.from([1100]),
    eave: Uint16Array.from([1100]),
    ridge: Uint16Array.from([1500]),
    rings: Uint16Array.from([1]),
    hole: new Uint8Array(1),
    ringVerts: Uint16Array.from([4]),
    xz,
    faces: Uint16Array.from([1]),
    faceRings: Uint16Array.from([1]),
    faceRingVerts: Uint16Array.from([4]),
    faceXzy: Uint16Array.from([100, 100, 1100, 300, 100, 1100, 300, 300, 1500, 100, 300, 1500]),
    facade: new Uint8Array(16),
    edges: new Uint8Array(0),
  };
}

describe('world edits', () => {
  it('brush falloff is 1 at the centre and 0 at the radius', () => {
    expect(falloff(0, 10)).toBe(1);
    expect(falloff(10, 10)).toBe(0);
    expect(falloff(5, 10)).toBeCloseTo(0.5);
  });

  it('raise, lower, level and smooth move the ground as asked', () => {
    expect(strokeHeight({ op: 'raise', x: 0, z: 0, r: 10, a: 2 }, 0, 0, 200)).toBe(202);
    expect(strokeHeight({ op: 'lower', x: 0, z: 0, r: 10, a: 2 }, 0, 0, 200)).toBe(198);
    expect(strokeHeight({ op: 'level', x: 0, z: 0, r: 10, a: 1, y: 190 }, 0, 0, 200)).toBe(190);
    // smooth pulls towards the fitted plane, keeping its slope
    expect(strokeHeight({ op: 'smooth', x: 0, z: 0, r: 10, a: 1, y: 200, gx: 0.1 }, 0, 0, 205)).toBe(200);
    expect(strokeHeight({ op: 'raise', x: 0, z: 0, r: 10, a: 2 }, 11, 0, 200)).toBe(200);
  });

  it('two neighbouring tiles agree on their shared border', () => {
    const n = 10;
    const cell = 100;
    const s = [{ op: 'raise' as const, x: 1000, z: 500, r: 300, a: 5 }];
    const a = grid(n, 0);
    const b = grid(n, 0);
    applyTerrain(a, n, cell, 0, 0, 200, s); // tile (0, 0)
    applyTerrain(b, n, cell, 1000, 0, 200, s); // tile (1, 0)
    const w = n + 2;
    for (let j = 0; j < w; j++) {
      // tile 0's vertex i = n + 1 lies at x = 1000, tile 1's vertex i = 1 too
      expect(a[j * w + n + 1]).toBeCloseTo(b[j * w + 1]!, 5);
    }
    expect(Math.max(...a)).toBeGreaterThan(4);
  });

  it('a removed building is hidden and a scaled one grows about its centre', () => {
    const B = oneBuilding(7);
    expect(applyBuildings(B, { '7': { del: true } })).toBe(1);
    expect(B.flags[0]! & 64).toBe(64);
    const C = oneBuilding(7);
    applyBuildings(C, { '7': { s: 2, h: 2 } });
    expect(Array.from(C.xz)).toEqual([0, 0, 400, 0, 400, 400, 0, 400]);
    expect(C.eave[0]).toBe(2100); // wall bottom 100 + 2 × 1000
    expect(C.faceXzy[2]).toBe(2100);
    const D = oneBuilding(8);
    expect(applyBuildings(D, { '7': { del: true } })).toBe(0);
    expect(D.flags[0]).toBe(0);
  });

  it('only well-formed documents load', () => {
    expect(sanitize(null).terrain).toEqual([]);
    expect(sanitize({ v: 99, terrain: [{ op: 'raise', x: 0, z: 0, r: 1, a: 1 }] }).terrain).toEqual([]);
    const ok = sanitize({
      v: 1,
      terrain: [{ op: 'raise', x: 0, z: 0, r: 1, a: 1 }, { op: 'dig' }],
      buildings: {},
    });
    expect(ok.terrain).toHaveLength(1);
  });

  it('a stroke near a tile corner touches the four tiles there', () => {
    expect(strokeTiles({ op: 'raise', x: 1000, z: 1000, r: 10, a: 1 }, 1000)).toHaveLength(4);
  });
});
