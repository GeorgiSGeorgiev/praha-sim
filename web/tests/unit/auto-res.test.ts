import { describe, expect, it } from 'vitest';
import { AutoRes, RES_STEPS } from '../../src/render/auto-res';

/** So many seconds with pictures that take `ms` at full resolution (`fixed` of it whatever the resolution). */
function run(a: AutoRes, seconds: number, ms: number, fixed = 0): number {
  let changes = 0;
  for (let t = 0; t < seconds * 1000;) {
    const took = fixed + (ms - fixed) * a.share ** 2;
    if (a.frame(took)) changes++;
    t += took;
  }
  return changes;
}

describe('a coarser picture while the frame rate is low', () => {
  it('goes down a little when it is slow, never below four fifths', () => {
    const a = new AutoRes();
    run(a, 60, 45);
    expect(a.share).toBe(RES_STEPS.at(-1));
    expect(a.share).toBeGreaterThanOrEqual(0.8);
  });
  it('stays full when it is fast, and through single long pictures', () => {
    const a = new AutoRes();
    for (let i = 0; i < 3000; i++) expect(a.frame(i % 10 ? 12 : 90)).toBe(false);
    for (let i = 0; i < 100; i++) expect(a.frame(900)).toBe(false);
    expect(a.share).toBe(1);
  });
  it('comes back when it is fast again, and does not go to and fro at any speed', () => {
    const a = new AutoRes();
    run(a, 30, 40);
    run(a, 90, 9);
    expect(a.share).toBe(1);
    for (let ms = 8; ms < 60; ms += 0.5) for (const fixed of [0, 5]) expect(run(new AutoRes(), 200, ms, fixed)).toBeLessThanOrEqual(2); // prettier-ignore
  });
  it('can be switched off', () => {
    const a = new AutoRes();
    run(a, 30, 40);
    a.set(false);
    expect(a.share).toBe(1);
    expect(run(a, 30, 40)).toBe(0);
  });
});
