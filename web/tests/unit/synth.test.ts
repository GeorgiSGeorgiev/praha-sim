import { describe, expect, it } from 'vitest';
import { bell, LOOP_NAMES, make, ONCE_NAMES, SR } from '../../src/audio/synth';

const rms = (a: Float32Array): number => Math.sqrt(a.reduce((s, v) => s + v * v, 0) / a.length);

describe('the sounds are made, not recorded', () => {
  it('every one is finite, loud enough and never over the limit; loops close', () => {
    let ms = 0;
    for (const n of [...LOOP_NAMES, ...ONCE_NAMES]) {
      const t = performance.now();
      const a = make(n);
      ms = Math.max(ms, performance.now() - t);
      let peak = 0;
      let step = 0;
      for (let i = 0; i < a.length; i++) {
        if (!Number.isFinite(a[i]!)) throw new Error(`${n} at ${i}`);
        peak = Math.max(peak, Math.abs(a[i]!));
        if (i) step = Math.max(step, Math.abs(a[i]! - a[i - 1]!));
      }
      expect(peak, n).toBeLessThanOrEqual(1);
      expect(rms(a), n).toBeGreaterThan(0.02);
      if (!(LOOP_NAMES as string[]).includes(n)) continue;
      // the step from the last sample to the first is no bigger than those inside
      expect(Math.abs(a[0]! - a[a.length - 1]!), n).toBeLessThanOrEqual(step * 1.05);
    }
    console.log(`slowest to make: ${ms.toFixed(0)} ms`);
  });
  it('a bell rings on its note and dies away', () => {
    const a = bell(300);
    expect(a.length).toBe(7 * SR);
    expect(rms(a.subarray(0, SR))).toBeGreaterThan(4 * rms(a.subarray(5 * SR, 6 * SR)));
  });
  it('is the same each time', () => {
    expect(make('guitar')).toEqual(make('guitar'));
  });
});
