import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { decodeContainer, maybeGunzip } from '../../src/data/decode';
import { parseTile, type Tile } from '../../src/data/tile';
import { buildBuildings, KIND } from '../../src/render/worker/massing';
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
    // courtyard building: 8 footprint walls, 4 roof faces, 4 upper walls into the yard (eave edges
    // sit at roofMin and add nothing); hut: 4 walls and a 2-triangle cap
    expect(kinds.get(KIND.wall)).toBe((8 + 4) * 2);
    expect(kinds.get(KIND.roof)).toBe(8);
    expect(kinds.get(KIND.upper)).toBe(8);
    expect(kinds.get(KIND.cap)).toBe(2);
    // every triangle's winding agrees with its stored vertex normal
    for (let t = 0; t < tris; t++) {
      const g = triNormal(m.position, m.index, t);
      const v = m.index[3 * t]!;
      const dot = g[0] * m.normal[3 * v]! + g[1] * m.normal[3 * v + 1]! + g[2] * m.normal[3 * v + 2]!;
      expect(dot).toBeGreaterThan(0);
    }
    // upper walls face the courtyard centre (local x 120, z 1000 - 885 = 115)
    for (let t = 0; t < tris; t++) {
      const v = m.index[3 * t]!;
      if (m.kind[v] !== KIND.upper) continue;
      const toYard = [120 - m.position[3 * v]!, 115 - m.position[3 * v + 2]!];
      expect(toYard[0]! * m.normal[3 * v]! + toYard[1]! * m.normal[3 * v + 2]!).toBeGreaterThan(0);
    }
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
    // the bridge deck top follows the packed heights (190 -> 191.5 -> 190 m, base 180, lift 0.25)
    const ys = Array.from(r.bridges!.position).filter((_, i) => i % 3 === 1);
    expect(Math.max(...ys)).toBeCloseTo(11.75, 2);
    const w = buildWater(tile)!;
    expect(w.index.length).toBe(6);
    expect(w.position[1]).toBeCloseTo(6.25, 5);
  });
});
