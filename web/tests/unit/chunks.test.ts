// Building chunks (render/tiles/chunks.ts): same triangles, shared buffers, bounds per cell.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CHUNKS, chunkGeometries, chunksOf } from '../../src/render/tiles/chunks';

describe('building chunks', () => {
  it('splits the index by cell without losing or duplicating a triangle', () => {
    const pos: number[] = [];
    const idx: number[] = [];
    // one small triangle in each of 20 places over a 1000 m tile
    for (let i = 0; i < 20; i++) {
      const x = (i * 97) % 1000;
      const z = (i * 211) % 1000;
      const v = pos.length / 3;
      pos.push(x, 0, z, x + 1, 0, z, x, 5, z + 1);
      idx.push(v, v + 1, v + 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    const chunks = chunkGeometries(g, 1000);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.length).toBeLessThanOrEqual(CHUNKS * CHUNKS);
    const seen: number[] = [];
    for (const c of chunks) {
      expect(c.getAttribute('position')).toBe(g.getAttribute('position')); // shared, not copied
      const a = c.getIndex()!.array;
      for (let k = c.drawRange.start; k < c.drawRange.start + c.drawRange.count; k++) seen.push(a[k]!);
      expect(c.boundingSphere!.radius).toBeLessThan(500);
    }
    expect(chunkGeometries(g, 1000, chunksOf(2)).length).toBe(1); // (a coarse tile: one draw call)
    expect(chunksOf(1)).toBe(CHUNKS);
    expect(seen.sort((a, b) => a - b)).toEqual([...idx].sort((a, b) => a - b));
  });
});
