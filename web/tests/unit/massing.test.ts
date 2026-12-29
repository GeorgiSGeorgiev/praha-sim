import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { decodeContainer, maybeGunzip } from '../../src/data/decode';
import { parseTile, type Tile } from '../../src/data/tile';
import { buildBuildings, EDGE_BYTES, KIND, ROLE_UPPER } from '../../src/render/worker/massing';
import { heightAt, terrainGrid, terrainMesh } from '../../src/render/worker/terrain-mesh';
import { buildRibbons, offsets } from '../../src/render/worker/ribbons';
import { buildWater } from '../../src/render/worker/water-mesh';

const path = fileURLToPath(new URL('../../../pipeline/tests/fixtures/tile_fixture.bin.gz', import.meta.url));

async function fixture(): Promise<Tile> {
  const b = readFileSync(path);
  const buf = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
  return parseTile(decodeContainer(await maybeGunzip(buf)));
}

/** Geometric normal of triangle t. */
function triNormal(pos: Float32Array, idx: Uint32Array, t: number): [number, number, number] {
  const [a, b, c] = [idx[3 * t]!, idx[3 * t + 1]!, idx[3 * t + 2]!];
  const ax = pos[3 * a]!,
    ay = pos[3 * a + 1]!,
    az = pos[3 * a + 2]!;
  const ux = pos[3 * b]! - ax,
    uy = pos[3 * b + 1]! - ay,
    uz = pos[3 * b + 2]! - az;
  const vx = pos[3 * c]! - ax,
    vy = pos[3 * c + 1]! - ay,
    vz = pos[3 * c + 2]! - az;
  return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
}

describe('massing', () => {
  it('builds walls, roof faces, courtyard upper walls and a cap with consistent winding', async () => {
    const tile = await fixture();
    const m = buildBuildings(tile);
    const tris = m.index.length / 3;
    const kinds = new Map<number, number>();
    for (let t = 0; t < tris; t++) {
      const k = m.kind[m.index[3 * t]!]!;
      kinds.set(k, (kinds.get(k) ?? 0) + 1);
    }
    // courtyard building: 8 footprint walls, 4 roof faces, 4 tall level-topped upper walls into the
    // yard, drawn as windowed facades (eave edges sit at roofMin and add nothing); hut: 4 walls and a
    // 2-triangle cap
    expect(kinds.get(KIND.wall)).toBe((8 + 4 + 4) * 2);
    expect(kinds.get(KIND.roof)).toBe(8);
    expect(kinds.get(KIND.upper)).toBeUndefined();
    expect(kinds.get(KIND.cap)).toBe(2);
    // every triangle's winding agrees with its stored vertex normal
    for (let t = 0; t < tris; t++) {
      const g = triNormal(m.position, m.index, t);
      const v = m.index[3 * t]!;
      const dot = g[0] * m.normal[3 * v]! + g[1] * m.normal[3 * v + 1]! + g[2] * m.normal[3 * v + 2]!;
      expect(dot).toBeGreaterThan(0);
    }
    // upper facades face the courtyard centre (local x 120, z 1000 - 885 = 115) and have bays
    let upper = 0;
    for (let t = 0; t < tris; t++) {
      const v = m.index[3 * t]!;
      if (m.edge[v * EDGE_BYTES] !== ROLE_UPPER) continue;
      upper++;
      expect(m.edge[v * EDGE_BYTES + 1]).toBeGreaterThan(0);
      const toYard = [120 - m.position[3 * v]!, 115 - m.position[3 * v + 2]!];
      expect(toYard[0]! * m.normal[3 * v]! + toYard[1]! * m.normal[3 * v + 2]!).toBeGreaterThan(0);
    }
    expect(upper).toBe(8);
    // outer walls of the courtyard building face away from it
    const v0 = m.index[0]!;
    expect(m.building[v0]).toBe(0);
  });
});

describe('terrain', () => {
  it('samples heights on the mesh triangles and builds an upward-facing grid with skirts', async () => {
    const tile = await fixture();
    const g = terrainGrid(tile);
    const mesh = terrainMesh(g);
    expect(mesh.position.length / 3).toBe(3 * 3 + 2 * 4 * 2);
    // grid vertex (i, j) = (1, 1) sits at x = z = 500 m (cell 500 m); sampled exactly
    const w = g.n + 2;
    expect(heightAt(g, 500, 500)).toBeCloseTo(g.h[2 * w + 2]!, 5);
    for (let t = 0; t < (g.n - 1) * (g.n - 1) * 2; t++) {
      expect(triNormal(mesh.position, mesh.index, t)[1]).toBeGreaterThan(0);
    }
  });
});

describe('ribbons and water', () => {
  it('offsets a straight line by half the width on both sides', () => {
    const off = offsets([0, 10, 20], [0, 0, 0], 2);
    expect(Array.from(off.slice(0, 4))).toEqual([0, -2, 0, 2]);
  });

  it('builds ground roads, a bridge deck and water from the fixture', async () => {
    const tile = await fixture();
    const r = buildRibbons(tile, terrainGrid(tile));
    expect(r.ground).not.toBeNull();
    expect(r.bridges).not.toBeNull();
    // the bridge deck top follows the packed heights (190 -> 191.5 -> 190 m, base 180, lift 0.25),
    // and its parapets stand 1.1 m above it
    const ys = Array.from(r.bridges!.position).filter((_, i) => i % 3 === 1);
    expect(Math.max(...ys)).toBeCloseTo(11.75 + 1.1, 2);
    const w = buildWater(tile)!;
    expect(w.index.length).toBe(6 + 4 * 6); // the open water and the shallow strip along its four shores
    expect(w.position[1]).toBeCloseTo(6.25, 5);
  });
});

describe('party walls', () => {
  // two 10 × 10 m buildings sharing the edge x = 10 (lattice: q = (m + 500) * 32); roofMin 12 m and 20 m
  const q = (m: number) => (m + 500) * 32;
  const sq = (x0: number) => [x0, 0, x0 + 10, 0, x0 + 10, 10, x0, 10].map(q);
  const tile = {
    buildings: {
      count: 2,
      id: new Uint32Array([1, 2]),
      flags: new Uint8Array([32, 32]),
      roofShape: new Uint8Array(2),
      useClass: new Uint8Array(2),
      floors: new Uint8Array(2),
      population: new Uint16Array(2),
      flats: new Uint16Array(2),
      wallBottom: new Uint16Array([0, 0]),
      roofMin: new Uint16Array([1200, 2000]),
      eave: new Uint16Array([1200, 2000]),
      ridge: new Uint16Array([1200, 2000]),
      rings: new Uint16Array([1, 1]),
      hole: new Uint8Array([0, 0]),
      ringVerts: new Uint16Array([4, 4]),
      xz: new Uint16Array([...sq(0), ...sq(10)]),
      faces: new Uint16Array(2),
      faceRings: new Uint16Array(0),
      faceRingVerts: new Uint16Array(0),
      faceXzy: new Uint16Array(0),
    },
  } as unknown as Tile;

  it('drops the shared wall of the lower building and starts the taller one above it', () => {
    const m = buildBuildings(tile);
    const walls: { b: number; minY: number; x: number }[] = [];
    for (let t = 0; t < m.index.length / 3; t++) {
      const v = m.index[3 * t]!;
      if (m.kind[v] !== KIND.wall) continue;
      let minY = Infinity;
      let allX10 = true;
      for (let k = 0; k < 3; k++) {
        const w = m.index[3 * t + k]!;
        minY = Math.min(minY, m.position[3 * w + 1]!);
        if (Math.abs(m.position[3 * w]! - 10) > 1e-3) allX10 = false;
      }
      if (allX10) walls.push({ b: m.building[v]!, minY, x: 10 });
    }
    // only building 2 (index 1) keeps a wall on x = 10, and only above building 1's roof (12 m)
    expect(walls.length).toBe(2);
    expect(walls.every((w) => w.b === 1 && Math.abs(w.minY - 12) < 1e-4)).toBe(true);
  });
});

describe('tunnel portals', () => {
  it('merges neighbouring mouths into one portal wide enough for all tracks', async () => {
    const { clusterPortals } = await import('../../src/render/worker/ribbons');
    const m = (x: number, z: number) => ({ x, y: 10, z, dx: 1, dz: 0, w: 5.8, h: 7, hill: 20 });
    const out = clusterPortals([m(0, 0), m(0.5, 4.5), m(-0.3, 9), m(200, 0)]);
    expect(out.length).toBe(2);
    const big = out.find((p) => p.x < 100)!;
    expect(big.w).toBeGreaterThan(9 + 5.8 - 0.1); // 9 m between the outer tracks plus one tube
    expect(big.x).toBeCloseTo(0.5, 1); // the face at the deepest mouth
    expect(big.z).toBeCloseTo(4.5, 1);
  });

  it('joins mouths through a chain of neighbours, whatever their order', async () => {
    const { clusterPortals } = await import('../../src/render/worker/ribbons');
    const m = (z: number) => ({ x: 0, y: 10, z, dx: 1, dz: 0, w: 5.8, h: 7, hill: 20 });
    expect(clusterPortals([m(0), m(20), m(10)]).length).toBe(1);
  });

  it('keeps each track at its own offset in the merged portal', async () => {
    const { clusterPortals } = await import('../../src/render/worker/ribbons');
    const m = (z: number) => ({
      x: 0,
      y: 10,
      z,
      dx: 1,
      dz: 0,
      w: 5.8,
      h: 7,
      hill: 20,
      tracks: [{ u: 0, half: 0.7175, top: 0.1 }],
    });
    const [p] = clusterPortals([m(0), m(4.5)]);
    const us = p!.tracks!.map((t) => t.u).sort((a, b) => a - b);
    expect(us[0]!).toBeCloseTo(-2.25, 5); // right of travel along +x is +z
    expect(us[1]!).toBeCloseTo(2.25, 5);
  });
});

describe('3D tunnel portal', () => {
  it('builds a headwall up to the hill, an arched tube and short wing walls', async () => {
    const { tunnelPortal } = await import('../../src/render/worker/tunnel-portal');
    const { Mesh } = await import('../../src/render/worker/ribbon-mesh');
    const m = new Mesh();
    tunnelPortal(m, 0, 10, 0, 1, 0, 6, 7, 25);
    const plain = m.take()!;
    const m2 = new Mesh();
    tunnelPortal(m2, 0, 10, 0, 1, 0, 6, 7, 25, [{ u: 0, half: 0.7175, top: 0.1 }]);
    const withRails = m2.take()!;
    // two level rails through the whole tube: every added vertex lies at the rail top
    const atTop = (b: { position: Float32Array }) =>
      Array.from(b.position).filter((y, i) => i % 3 === 1 && Math.abs(y - 10.1) < 1e-4).length;
    const added = (withRails.position.length - plain.position.length) / 3;
    expect(added).toBeGreaterThanOrEqual(2 * 4 * 3); // two rails, a quad per tube section
    expect(atTop(withRails) - atTop(plain)).toBe(added);
    const b = plain;
    const ys = Array.from(b.position).filter((_, i) => i % 3 === 1);
    const xs = Array.from(b.position).filter((_, i) => i % 3 === 0);
    expect(Math.max(...ys)).toBeGreaterThanOrEqual(25 + 0.29); // meets the hillside (float32) over the tunnel
    expect(Math.max(...xs)).toBeGreaterThan(2.5); // the tube runs into the hill
    expect(Math.min(...xs)).toBeLessThan(-5); // short wing walls along the cutting
    expect(Math.min(...xs)).toBeGreaterThan(-7); // ...not reaching far out (user item 7)
    expect(b.index.length / 3).toBeGreaterThan(100);
    // the inside ends just behind the face in a black back (user 2026-12-08: nothing shows through the
    // opening): the floor at the track reaches only that deep
    const floor = [];
    for (let i = 0; i < b.position.length; i += 3)
      if (Math.abs(b.position[i + 1]! - 10.06) < 0.01) floor.push(b.position[i]!);
    expect(Math.max(...floor)).toBeCloseTo(0.15, 2);
  });

  it('fits an underpass opening under the street over it (Těšnov, user 2026-12-08)', async () => {
    const { tunnelPortal } = await import('../../src/render/worker/tunnel-portal');
    const { Mesh } = await import('../../src/render/worker/ribbon-mesh');
    const top = (hill: number, minH = 4.6) => {
      const m = new Mesh();
      tunnelPortal(m, 0, 10, 0, 1, 0, 6, 7, hill, [], minH);
      return Math.max(...Array.from(m.take()!.position).filter((_, i) => i % 3 === 1));
    };
    expect(top(15.5)).toBeCloseTo(15.8, 3); // street 5.5 m over the track: 4.7 m opening, wall at the street
    expect(top(13)).toBeCloseTo(10 + 4.6 + 0.8, 3); // never lower than the least clearance
    expect(top(25)).toBeCloseTo(25.3, 3); // a hill over the tube: as before
  });
});
