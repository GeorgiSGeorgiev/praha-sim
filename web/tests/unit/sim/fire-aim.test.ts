import { describe, expect, it } from 'vitest';
import { Buildings } from '../../../src/sim/buildings';
import type { FireData } from '../../../src/sim/data/fire';
import { aimStretch, hoseSpot, MONITOR_M } from '../../../src/sim/events/fire-aim';

/** Square buildings [x, z, half side, height]. */
function town(b: readonly (readonly [number, number, number, number])[]): FireData {
  const n = b.length;
  return {
    id: Uint32Array.from(b, (_, k) => k + 1),
    x: Float32Array.from(b, (q) => q[0]),
    z: Float32Array.from(b, (q) => q[1]),
    height: Float32Array.from(b, (q) => q[3]),
    oStart: Uint32Array.from({ length: n + 1 }, (_, k) => 4 * k),
    oxz: Float32Array.from(b.flatMap(([, , h]) => [-h, -h, h, -h, h, h, -h, h])),
  } as unknown as FireData;
}
const ring = (x: number, z: number, h: number): number[] => [
  x - h,
  z - h,
  x + h,
  z - h,
  x + h,
  z + h,
  x - h,
  z + h,
];

describe('water past the other buildings (user 2026-12-22)', () => {
  const out = new Float64Array(4);
  const spot = new Float64Array(2);

  it('reaches the facade in the open, and never through a house between', () => {
    const open = new Buildings(town([[0, 0, 8, 15]]));
    const d = aimStretch(open, ring(0, 0, 8), 0, 15, 0, MONITOR_M, 25, 45, out);
    expect(d).toBeGreaterThan(16);
    expect(d).toBeLessThan(18);
    // the stretch lies on the facade that faces the engine
    expect(out[1]).toBeCloseTo(8);
    expect(out[3]).toBeCloseTo(8);
    expect(hoseSpot(open, 0, 15, 0, 25, out, spot)).toBe(true);
    expect(spot[1]).toBeGreaterThan(8);
    const shut = new Buildings(
      town([
        [0, 0, 8, 15],
        [0, 18, 6, 20],
      ]),
    );
    expect(aimStretch(shut, ring(0, 0, 8), 0, 15, 0, MONITOR_M, 34, 45, out)).toBe(Infinity);
  });

  it('goes over a shed but not through its wall at the hose crew’s height', () => {
    const B = new Buildings(
      town([
        [0, 0, 8, 15],
        [0, 18, 6, 3],
      ]),
    );
    expect(aimStretch(B, ring(0, 0, 8), 0, 15, 0, MONITOR_M, 34, 45, out)).toBeLessThan(30);
    expect(B.clear(0, 1, 34, 0, 1, 10, 0, -1)).toBe(false);
    expect(B.at(0, 18)).toBe(true);
    expect(B.at(0, 27)).toBe(false);
  });
});
