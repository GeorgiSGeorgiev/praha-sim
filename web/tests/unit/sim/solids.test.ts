// Nobody walks through a wall, a stall or into the river, and people go round what stands in their way
// (sim/peds/solids.ts, walkers.ts follow).
import { describe, expect, it } from 'vitest';
import type { Fair } from '../../../src/core/fairs';
import { ARCH } from '../../../src/sim/peds/archetypes';
import { Solids } from '../../../src/sim/peds/solids';
import { Walkers } from '../../../src/sim/peds/walkers';
import { bodyOf, walk as follow } from '../../../src/sim/peds/walking';

/** One walker from (0, −8) whose path runs straight to (0, 8) and on; the way they really went. */
function walk(S: Solids, x = 0, arch: number = ARCH.tourist, y = NaN, secs = 40): [number, number][] {
  const P = new Walkers(1);
  P.add();
  P.arch[0] = arch;
  P.v[0] = 1.2;
  const pt = new Float64Array([x, NaN, -8, Math.PI / 2, 0]);
  const out: [number, number][] = [];
  for (let t = 0; t < secs; t += 0.1) {
    follow(P, 0, pt, 0.1, S, y);
    out.push([P.dispX[0]!, P.dispZ[0]!]);
    pt[2] = Math.min(14, pt[2]! + 0.12);
  }
  return out;
}
const wall = (x0: number, x1: number, ground = 1, y = 0): Solids =>
  new Solids({ version: 1, lines: [[20, ground, x0 * 10, 0, y * 10, (x1 - x0) * 10, 0, 0]] });
const FAIR = { id: 'm', kind: 'xmas', x: 0, z: 0, from: '11-28', to: '01-06', hours: [10, 22], crowd: 900, stalls: [-3.3, 0, -Math.PI / 2, 0, 0, -Math.PI / 2, 3.3, 0, -Math.PI / 2] } as unknown as Fair; // prettier-ignore

describe('what stands in the way is solid', () => {
  it('a wall is walked round, never through', () => {
    const w = walk(wall(-3, 5));
    for (const [x, z] of w) if (x > -3 && x < 5) expect(Math.abs(z)).toBeGreaterThan(0.45);
    expect(w.at(-1)![1]).toBeGreaterThan(12);
  });
  it('who walks a dog keeps further off', () => {
    const off = (arch: number): number => {
      const P = new Walkers(1);
      P.add();
      P.arch[0] = arch;
      P.v[0] = 1;
      const S = wall(-50, 50);
      for (let k = 0; k < 60; k++)
        follow(P, 0, new Float64Array([k * 0.1, NaN, k ? -0.1 : -3, 0, 0]), 0.1, S);
      return -P.dispZ[0]!;
    };
    expect(off(ARCH.tourist)).toBeCloseTo(0.2 + bodyOf(ARCH.tourist), 1);
    expect(off(ARCH.dog)).toBeGreaterThan(off(ARCH.tourist) + 0.2);
  });
  it('a parapet stops who is on the bridge, not who walks under it', () => {
    const S = wall(-90, 90, 0, 10);
    expect(walk(S, 0, ARCH.tourist, 10, 14).at(-1)![1]).toBeLessThan(-0.4);
    expect(walk(S).at(-1)![1]).toBeGreaterThan(12);
  });
  it('stalls are solid while the market stands and gone when it does not', () => {
    const S = new Solids(null, [FAIR]);
    S.setTime(Date.UTC(2026, 11, 12, 15));
    const w = walk(S);
    for (const [x, z] of w) expect(S.depth(x, z)).toBeLessThan(0.01);
    expect(w.at(-1)![1]).toBeGreaterThan(12);
    S.setTime(Date.UTC(2026, 9, 12, 15));
    expect(Math.max(...walk(S).map(([x]) => Math.abs(x)))).toBeLessThan(1e-3);
  });
  it("nobody comes near the water's edge, and who stands in it is put ashore", () => {
    // land at z < 0: on the left of a line that runs towards −x
    const S = new Solids({ version: 1, lines: [[100, 2, 900, 0, 0, -1800, 0, 0]] });
    expect(Math.max(...walk(S, 0, ARCH.tourist, NaN, 14).map(([, z]) => z))).toBeLessThan(-1.25);
    S.push(0, 1.5, 0, 1.5, 0.3, NaN);
    expect(S.z).toBeLessThan(-1.25);
  });

  it('a traffic light put up later is in the way too, and gone when the lights are placed anew', () => {
    const S = new Solids({ version: 1, lines: [[10, 1, 0, 0, 0, 100, 0, 0]] });
    S.setPosts([20], [5], [NaN], 0.06);
    expect(S.push(19, 5, 19.9, 5, 0.25, NaN)).toBe(true);
    expect(S.x).toBeLessThan(19.75);
    expect(S.push(5, 1, 5, 0.1, 0.25, NaN)).toBe(true);
    S.setPosts([], [], [], 0.06);
    expect(S.push(19, 5, 19.9, 5, 0.25, NaN)).toBe(false);
    expect(S.push(5, 1, 5, 0.1, 0.25, NaN)).toBe(true);
  });
});
