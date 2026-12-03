import { describe, expect, it } from 'vitest';
import { DECK_DEPTH, Mesh, type RGB } from '../../src/render/worker/ribbon-mesh';
import { slab } from '../../src/render/worker/ribbon-slab';

const TOP: RGB = [1, 2, 3];
const SIDE: RGB = [4, 5, 6];

/** Normal of each triangle from its winding (three.js: counter-clockwise is the front). */
function faces(m: Mesh): { ny: number; nx: number; nz: number; y: number }[] {
  const b = m.take()!;
  const p = (i: number) => [b.position[3 * i]!, b.position[3 * i + 1]!, b.position[3 * i + 2]!] as const;
  const out = [];
  for (let t = 0; t < b.index.length; t += 3) {
    const [a, c, d] = [p(b.index[t]!), p(b.index[t + 1]!), p(b.index[t + 2]!)];
    const u = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    const n = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
    const l = Math.hypot(n[0]!, n[1]!, n[2]!) || 1;
    out.push({ nx: n[0]! / l, ny: n[1]! / l, nz: n[2]! / l, y: (a[1] + c[1] + d[1]) / 3 });
  }
  return out;
}

describe('railway bridge slab', () => {
  for (const [name, xs, zs] of [
    ['clockwise', [0, 10, 10, 0], [0, 0, 10, 10]],
    ['counter-clockwise', [0, 0, 10, 10], [0, 10, 10, 0]],
  ] as const) {
    it(`faces its top up, its underside down and its walls out (${name} outline)`, () => {
      const m = new Mesh();
      slab(m, [...xs], [...zs], [200, 200, 200, 200], 0.3, TOP, SIDE);
      const f = faces(m);
      const top = f.filter((t) => Math.abs(t.y - (200.3 - 0.06)) < 1e-3 && Math.abs(t.ny) > 0.9);
      const under = f.filter(
        (t) => Math.abs(t.y - (200.3 - 0.06 - DECK_DEPTH)) < 1e-3 && Math.abs(t.ny) > 0.9,
      );
      expect(top.length).toBe(2);
      expect(top.every((t) => t.ny > 0)).toBe(true);
      expect(under.length).toBe(2);
      expect(under.every((t) => t.ny < 0)).toBe(true);
      // walls: their normal points away from the centre (5, 5)
      const walls = f.filter((t) => Math.abs(t.ny) < 0.1);
      expect(walls.length).toBe(8);
      const b = new Mesh();
      slab(b, [...xs], [...zs], [200, 200, 200, 200], 0.3, TOP, SIDE);
      const buf = b.take()!;
      for (let t = 0; t < buf.index.length; t += 3) {
        const i = buf.index[t]!;
        const j = buf.index[t + 1]!;
        const k = buf.index[t + 2]!;
        const cx = (buf.position[3 * i]! + buf.position[3 * j]! + buf.position[3 * k]!) / 3;
        const cz = (buf.position[3 * i + 2]! + buf.position[3 * j + 2]! + buf.position[3 * k + 2]!) / 3;
        const w = f[t / 3]!;
        if (Math.abs(w.ny) < 0.1) expect(w.nx * (cx - 5) + w.nz * (cz - 5)).toBeGreaterThan(0);
      }
    });
  }
});
