import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { decodeContainer, maybeGunzip } from '../../src/data/decode';
import { FACADE_BYTES, parseTile, type Tile } from '../../src/data/tile';
import { KIT_KIND } from '../../src/render/buildings/facade-shader';
import { buildKits } from '../../src/render/worker/kits';
import { BANDS, CELLS, KIND_BAND } from '../../src/render/worker/kits/kit-out';
import { windowRect } from '../../src/render/worker/kits/facade-rec';
import { KitView } from '../../src/render/tiles/kit-view';

const path = fileURLToPath(new URL('../../../pipeline/tests/fixtures/tile_fixture.bin.gz', import.meta.url));

/** The shared fixture tile with a synthetic facade record and street edges on building 0. */
async function tileWithFacade(bits = 255): Promise<Tile> {
  const b = readFileSync(path);
  const buf = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
  const t = parseTile(decodeContainer(await maybeGunzip(buf)));
  const B = t.buildings;
  const f = new Uint8Array(B.count * FACADE_BYTES);
  // E05 tenement: 4 floors (4.0 m ground floor + 3.2 m storeys), rect windows, oriel corner,
  // tiled roof with many dormers, all kit bits, chimney
  f.set([5, 0, 0, 80, 5, 0, 0, 4, 40, 32, 30, 2, 2, 5, 1, 2], 0);
  f[26] = 1 | (1 << 4);
  f[27] = bits;
  f[28] = 42;
  B.facade = f;
  const nv = B.xz.length / 2;
  const e = new Uint8Array(nv * 4);
  for (let v = 0; v < B.ringVerts[0]! + B.ringVerts[1]!; v++) e.set([1 | (v === 0 ? 8 : 0), 6, 2, 3], v * 4);
  B.edges = e;
  return t;
}

describe('LOD0 kits', () => {
  it('emits pieces with consistent winding, bucketed by cell and band', async () => {
    const k = buildKits(await tileWithFacade())!;
    expect(k).not.toBeNull();
    const tris = k.index.length / 3;
    expect(tris).toBeGreaterThan(100);
    let sum = 0;
    const bands = new Set<number>();
    for (let i = 0; i < CELLS * CELLS * BANDS; i++) {
      sum += k.ranges[2 * i + 1]!;
      if (k.ranges[2 * i + 1]!) bands.add(i % BANDS);
    }
    expect(sum).toBe(k.index.length);
    expect(bands).toEqual(new Set([0, 1, 2]));
    const p = k.position;
    for (let t = 0; t < tris; t++) {
      const [a, b, c] = [k.index[3 * t]!, k.index[3 * t + 1]!, k.index[3 * t + 2]!];
      const u = [p[3 * b]! - p[3 * a]!, p[3 * b + 1]! - p[3 * a + 1]!, p[3 * b + 2]! - p[3 * a + 2]!];
      const v = [p[3 * c]! - p[3 * a]!, p[3 * c + 1]! - p[3 * a + 1]!, p[3 * c + 2]! - p[3 * a + 2]!];
      const g = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
      const dot = g[0]! * k.normal[3 * a]! + g[1]! * k.normal[3 * a + 1]! + g[2]! * k.normal[3 * a + 2]!;
      expect(dot).toBeGreaterThanOrEqual(0);
    }
    const kinds = new Set(Array.from(k.kind, (v) => v % KIND_BAND));
    const kindBands = new Set(Array.from(k.kind, (v) => Math.floor(v / KIND_BAND)));
    expect(kindBands.size).toBe(BANDS); // far, mid and near pieces all occur
    expect(kinds.has(KIT_KIND.trim)).toBe(true); // cornice, sills
    expect(kinds.has(KIT_KIND.metal)).toBe(true); // balconies, fascia
    expect(kinds.has(0)).toBe(true); // oriel faces carry shader windows
  });

  it('puts sills exactly under the shader windows', async () => {
    const t = await tileWithFacade(8); // sills only
    const k = buildKits(t)!;
    const yb = t.buildings.wallBottom[0]! / 100;
    const w = windowRect(1, 1, 3.2, { ww: 0, wh: 0, sill: 0 });
    const tops = new Set<number>();
    for (let i = 0; i < k.kind.length; i++)
      if (k.normal[3 * i + 1]! > 100) tops.add(Math.round(k.position[3 * i + 1]! * 100));
    // sill tops at ground floor top + floor offset + sill height; the 15 m wall holds floors 1 and 2 only
    for (let fl = 1; fl < 3; fl++)
      expect(tops.has(Math.round((yb + 4.0 + (fl - 1) * 3.2 + w.sill) * 100))).toBe(true);
  });

  it('draws only the cells within the radius, merging neighbours into few ranges', async () => {
    const k = buildKits(await tileWithFacade())!;
    const view = new KitView(k, new THREE.MeshBasicMaterial(), 0, 0);
    view.update(-1e5, 0, -1e5, [300, 200, 100]);
    expect(view.mesh.visible).toBe(false);
    view.update(500, 0, 500, [2000, 2000, 2000]);
    expect(view.mesh.visible).toBe(true);
    const total = view.mesh.geometry.groups.reduce((a, g) => a + g.count, 0);
    expect(total).toBe(k.index.length);
    expect(view.mesh.geometry.groups.length).toBe(1);
  });
});
