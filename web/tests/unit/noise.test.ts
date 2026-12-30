import { describe, expect, it } from 'vitest';
import { noiseBytes } from '../../src/render/noise';

describe('soft noise', () => {
  it('is even over the whole range and the same in every run', () => {
    const a = noiseBytes();
    expect(noiseBytes()).toEqual(a);
    const bins = new Array(8).fill(0);
    for (const v of a) bins[v >> 5]++;
    for (const n of bins) expect(n / a.length).toBeCloseTo(1 / 8, 1);
    let same = 0;
    for (let i = 1; i < a.length; i++) if (Math.abs(a[i]! - a[i - 1]!) < 8) same++;
    expect(same / a.length).toBeLessThan(0.1); // no runs of like values
  });
});
