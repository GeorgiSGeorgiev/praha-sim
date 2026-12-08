import { describe, expect, it } from 'vitest';
import { KitOut, type Frame } from '../../src/render/worker/kits/kit-out';

// A wall along +x from the origin, facing -z; one opening from u = 4 to 8, 5 m high.
const f: Frame = { ox: 0, oz: 0, tx: 1, tz: 0, nx: 0, nz: -1 };

/** Every emitted vertex as [u, y] (u = x along this wall). */
function verts(o: KitOut): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < o.pos.length; i += 3) out.push([o.pos.data[i]!, o.pos.data[i + 1]!]);
  return out;
}

const near = (a: number, b: number) => Math.abs(a - b) < 1e-4;
const has = (v: [number, number][], u: number, y: number) => v.some(([a, b]) => near(a, u) && near(b, y));
const inside = ([u, y]: [number, number]) => u > 4 + 1e-6 && u < 8 - 1e-6 && y < 5 - 1e-6;

describe('kit pieces round a passage opening', () => {
  it('a band across the opening is cut round it and stays whole above it', () => {
    const o = new KitOut();
    o.holes.push(4, 8, 5);
    o.box(f, 0, 12, 3.8, 4.2, 0, 0.2); // shop fascia across the opening
    o.box(f, 0, 12, 7, 7.2, 0, 0.2); // string course above it
    const v = verts(o);
    expect(v.some(inside)).toBe(false);
    expect(has(v, 0, 3.8) && has(v, 12, 4.2)).toBe(true); // the parts beside it remain
    expect(has(v, 0, 7) && has(v, 12, 7)).toBe(true); // the band above is one piece
    expect(v.some(([u, y]) => near(y, 7) && u > 0.01 && u < 11.99)).toBe(false);
  });

  it('a tall piece keeps the part above the opening; polygons in it are dropped', () => {
    const o = new KitOut();
    o.holes.push(4, 8, 5);
    o.box(f, 5.8, 6.2, 0, 9, 0, 0.1); // a pilaster from the ground
    o.at(0, f, 5, 3, 0.1);
    o.at(1, f, 7, 3, 0.1);
    o.at(2, f, 6, 4, 0.1);
    o.poly(3, 0, 0, -1); // a pediment in the opening
    const v = verts(o);
    expect(v.some(inside)).toBe(false);
    expect(near(Math.min(...v.map(([, y]) => y)), 5)).toBe(true);
    o.holes.length = 0;
    o.poly(3, 0, 0, -1); // without the opening it is drawn
    expect(verts(o).length).toBe(v.length + 3);
  });
});
