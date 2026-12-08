import { describe, expect, it } from 'vitest';
import { smoothTop } from '../../src/render/worker/wall-line';

// a 100 m wall sampled every 2.5 m, the ground beside it rising 0.1 per metre
const xs = Array.from({ length: 41 }, (_, i) => i * 2.5);
const zs = xs.map(() => 0);

describe('historic wall tops', () => {
  it('run smooth over a zig-zagging grid ground (Vyšehrad, Castle, 2026-12-08)', () => {
    const upper = xs.map((x, i) => 200 + 0.1 * x + (i % 2 ? 1.5 : -1.5));
    const top = smoothTop(xs, zs, upper, 8);
    // away from the ends the top steps by about the slope, not by the 3 m zig-zag
    for (let i = 5; i < 35; i++) expect(Math.abs(top[i + 1]! - top[i]! - 0.25)).toBeLessThan(0.6);
    // and it stays near the ground's mean + the wall height
    expect(top[20]! - (200 + 0.1 * xs[20]! + 8)).toBeLessThan(1.6);
  });

  it('never sink into a hump of the ground', () => {
    const upper = xs.map((x) => (Math.abs(x - 50) < 3 ? 210 : 200));
    const top = smoothTop(xs, zs, upper, 4);
    for (let i = 0; i < xs.length; i++) expect(top[i]!).toBeGreaterThanOrEqual(upper[i]! + 4 * 0.6 - 1e-9);
  });
});
