import { describe, expect, it } from 'vitest';
import { Followers, LEAD_M } from '../../src/render/agents/followers';

describe('dogs and prams', () => {
  it('a dog stays on the lead, turns by itself, and does not swing round when its owner does', () => {
    const F = new Followers(1);
    let was = NaN;
    let differs = 0;
    for (let t = 0; t < 900; t++) {
      const h = t < 600 ? 0 : Math.PI / 2;
      const x = Math.min(t, 600) * 0.033 * 1.3;
      F.begin(0.033);
      F.dog(0, 7, x, 0, h, 0.033);
      expect(Math.hypot(F.x[0]! - x, F.z[0]!)).toBeLessThan(LEAD_M + 0.01);
      if (t) expect(Math.abs(F.h[0]! - was)).toBeLessThan(0.16);
      was = F.h[0]!;
      if (Math.abs(F.h[0]! - h) > 0.15) differs++;
    }
    expect(differs).toBeGreaterThan(60);
  });

  it('a pram comes round slowly, and never while it stands', () => {
    const F = new Followers(1);
    F.pram(0, 3, 0, 0, 0, 0.033);
    for (let t = 0; t < 30; t++) expect(F.pram(0, 3, 0, 0, 2, 0.033)).toBe(0);
    let h = 0;
    for (let t = 1; t < 90; t++) {
      const n = F.pram(0, 3, t * 0.04, 0, 2, 0.033);
      expect(n - h).toBeLessThan(1.5 * 0.033 + 1e-6);
      h = n;
    }
    expect(h).toBeCloseTo(2, 1);
  });
});
