import { describe, expect, it } from 'vitest';
import { barred, NO_FENCE } from '../../src/render/fx/race-clear';

/** A course along the given points, a point every 8 m, 4 m each side. */
function path(pts: [number, number, number?][], half = 4) {
  const x: number[] = [];
  const z: number[] = [];
  const y: number[] = [];
  for (let k = 0; k + 1 < pts.length; k++) {
    const [ax, az, ay = NaN] = pts[k]!;
    const [bx, bz] = pts[k + 1]!;
    const n = Math.round(Math.hypot(bx - ax, bz - az) / 8);
    for (let j = 0; j < n; j++) {
      x.push(ax + ((bx - ax) * j) / n);
      z.push(az + ((bz - az) * j) / n);
      y.push(ay);
    }
  }
  const n = x.length;
  return { n, x, z, y, half: new Array<number>(n).fill(half) } as unknown as Parameters<typeof barred>[0];
}
const cut = (b: Uint8Array) => b.filter((v) => v & NO_FENCE).length;

describe('fences along a race', () => {
  it('stand all along a straight course', () => {
    expect(
      cut(
        barred(
          path([
            [0, 0],
            [400, 0],
          ]),
          8,
          1,
          2,
        ),
      ),
    ).toBe(0);
  });
  it('leave the way free where the course crosses itself, and only there', () => {
    const loop = path([
      [0, 0],
      [200, 0],
      [200, 104],
      [104, 104],
      [104, -96],
    ]);
    const n = cut(barred(loop, 8, 1, 2));
    // both ways through: about 7 m on each of the four sides, and the insides of the corners
    expect(n).toBeGreaterThan(10);
    expect(n).toBeLessThan(40);
  });
  it('stand on over a stretch in a tunnel below', () => {
    const over = path([
      [0, 0],
      [200, 0],
      [200, 104],
      [104, 104, 180],
      [104, -96],
    ]);
    const flat = path([
      [0, 0],
      [200, 0],
      [200, 104],
      [104, 104],
      [104, -96],
    ]);
    expect(cut(barred(over, 8, 1, 2))).toBeLessThan(cut(barred(flat, 8, 1, 2)) - 8);
  });
  it('are left out where the course is squeezed past a house', () => {
    const b = barred(
      path(
        [
          [0, 0],
          [80, 0],
        ],
        1,
      ),
      8,
      1,
      2,
    );
    expect(cut(b)).toBe(b.length);
  });
});
