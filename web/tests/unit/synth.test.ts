import { describe, expect, it } from 'vitest';
import { bell, LOOP_NAMES, make, ONCE_NAMES, SR } from '../../src/audio/synth';

const rms = (a: Float32Array): number => Math.sqrt(a.reduce((s, v) => s + v * v, 0) / a.length);

describe('the computer-made sounds', () => {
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
  }, 90_000);
  it('a bell rings on its note and dies away', () => {
    const a = bell(300);
    expect(a.length).toBe(7 * SR);
    expect(rms(a.subarray(0, SR))).toBeGreaterThan(4 * rms(a.subarray(5 * SR, 6 * SR)));
  });
  /** Share of the strength in tones that stand out of their neighbours (0: noise, 1: whistles). */
  const tonal = (a: Float32Array): number => {
    // (every fourth value, softened before: up to 2.7 kHz is enough, and it takes a sixteenth of the time)
    const n = 1024;
    const b = Float32Array.from({ length: (a.length >> 2) - 1 }, (_, i) => (a[4 * i]! + a[4 * i + 1]! + a[4 * i + 2]! + a[4 * i + 3]!) / 4); // prettier-ignore
    const cos = Float64Array.from({ length: n }, (_, i) => Math.cos((2 * Math.PI * i) / n));
    let best = 0;
    for (let at = 0; at + n < b.length; at += 6 * n) {
      let [sum, top] = [0, 0];
      // from 700 Hz to about 2.6 kHz
      for (let k = 130; k < 480; k++) {
        let [re, im] = [0, 0];
        for (let i = 0; i < n; i++) {
          const h = b[at + i]! * (0.5 - 0.5 * cos[i]!);
          re += h * cos[(k * i) % n]!;
          im += h * cos[(k * i + 3 * (n / 4)) % n]!;
        }
        const p = re * re + im * im;
        sum += p;
        top = Math.max(top, p);
      }
      if (sum > 1e-4) best = Math.max(best, top / sum);
    }
    return best;
  };
  it('machines, fire and wet tyres are noise without beeps; a siren is a tone', () => {
    for (const n of ['works', 'site', 'fire', 'carwet', 'paddle', 'jet'] as const)
      expect(tonal(make(n)), n).toBeLessThan(0.12);
    expect(tonal(make('sirenhilo'))).toBeGreaterThan(0.3);
  }, 60_000);
  it('a jet roars evenly, without the beat of a steam engine', () => {
    for (const name of ['jet', 'jetfan'] as const) {
      const a = make(name);
      const n = Math.round(0.1 * SR);
      const db: number[] = [];
      for (let at = 0; at + n <= a.length; at += n) {
        let e = 0;
        for (let i = at; i < at + n; i++) e += a[i]! * a[i]!;
        db.push(10 * Math.log10(e / n));
      }
      const mean = db.reduce((s, v) => s + v, 0) / db.length;
      const spread = Math.sqrt(db.reduce((s, v) => s + (v - mean) ** 2, 0) / db.length);
      expect(spread, name).toBeLessThan(1);
    }
  });
  it('is the same each time', () => {
    expect(make('guitar')).toEqual(make('guitar'));
  });
});
