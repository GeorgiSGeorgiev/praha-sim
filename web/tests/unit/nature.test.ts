// Stones and plants along the shores, and what grows in meadows and woods.
import { isWater } from '../../src/render/style';
import { poolLevel } from '../../src/render/tiles/pools';
import { describe, expect, it } from 'vitest';
import { REACH_M, ROW, sow, THING } from '../../src/render/nature/sow';
import { natureShapes } from '../../src/render/nature/shapes';
import { POND, RIVER, SHORE_ROW, shoreThings, type Shore } from '../../src/render/worker/shore';

function pond(kind: number): Shore {
  const n = 40;
  const s: Shore = {
    piece: 0,
    kind,
    x: new Float64Array(n),
    z: new Float64Array(n),
    y: new Float64Array(n).fill(10),
    inX: new Float64Array(n),
    inZ: new Float64Array(n),
    len: new Float64Array(n),
    cut: new Uint8Array(n),
    left: true,
  };
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    [s.x[i], s.z[i], s.inX[i], s.inZ[i]] = [100 + 50 * Math.cos(a), 100 + 50 * Math.sin(a), -Math.cos(a), -Math.sin(a)]; // prettier-ignore
    s.len[i] = (2 * Math.PI * 50) / n;
  }
  return s;
}

describe('shores', () => {
  it('has stones and plants at the edge of a pond and leaves part of it open; none on a river or a wall', () => {
    const rows = shoreThings([pond(POND)], () => 10.2);
    const n = rows.length / SHORE_ROW;
    expect(n).toBeGreaterThan(60);
    expect(n).toBeLessThan(600);
    for (let i = 0; i < n; i++) {
      const d = 50 - Math.hypot(rows[i * SHORE_ROW]! - 100, rows[i * SHORE_ROW + 2]! - 100);
      expect(d).toBeGreaterThan(-1);
      expect(d).toBeLessThan(7);
      expect(Math.abs(rows[i * SHORE_ROW + 1]! - 10)).toBeLessThan(0.4);
    }
    expect(shoreThings([pond(RIVER)], () => 10.2)).toHaveLength(0);
    expect(shoreThings([pond(POND)], () => 13)).toHaveLength(0);
  });
});

describe('the level of a pond', () => {
  it('is known on the water a drawn piece covers, also under trees, and only near its shore', () => {
    for (const c of [31, 14, 31 | 128]) expect(isWater(c)).toBe(true);
    for (const c of [15, 34, 255]) expect(isWater(c)).toBe(false);
    const pools = [0, 178, 0, 100, 179, 0];
    expect(poolLevel(pools, 10, 0, 90)).toBe(178);
    expect(poolLevel(pools, 60, 0, 90)).toBe(179);
    expect(poolLevel(pools, 300, 0, 90)).toBeNaN();
  });
});

describe('undergrowth', () => {
  const ground = (c: number) => ({ classAt: () => c, heightAt: () => 5 });
  const kinds = (c: number, fine: boolean) => {
    const rows = sow(ground(c), 240, -480, 24, fine);
    return Array.from({ length: rows.length / ROW }, (_, i) => rows[i * ROW + 5]!);
  };
  it('grows by the ground: thickets in the wood, high grass in the meadow, nothing on a street', () => {
    expect(kinds(34, false).filter((k) => k === THING.under).length).toBeGreaterThan(15);
    expect(kinds(33, true).length).toBeGreaterThan(kinds(20, true).length);
    expect(kinds(10, true)).toHaveLength(0);
    expect(kinds(10, false)).toHaveLength(0);
  });
  it('is the same whenever one comes back', () => {
    expect(sow(ground(34), 0, 0, 24, false)).toEqual(sow(ground(34), 0, 0, 24, false));
  });
  it('has a model and a sight for every kind', () => {
    const shapes = natureShapes();
    expect(shapes).toHaveLength(REACH_M.length);
    for (const g of shapes) expect(g.getAttribute('position').count).toBeLessThan(1500);
  });
});
