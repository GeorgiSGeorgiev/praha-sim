import { describe, expect, it } from 'vitest';
import { Rng, hashString } from '../../src/core/rng';

describe('Rng', () => {
  it('is deterministic for the same seed', () => {
    const a = new Rng(42);
    const b = new Rng(42);
    const seqA = Array.from({ length: 5 }, () => a.next());
    const seqB = Array.from({ length: 5 }, () => b.next());
    expect(seqA).toEqual(seqB);
  });

  it('produces values in [0, 1) and integers in range', () => {
    const r = new Rng(7);
    for (let i = 0; i < 10_000; i++) {
      const v = r.next();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
      const n = r.int(3, 9);
      expect(n).toBeGreaterThanOrEqual(3);
      expect(n).toBeLessThan(9);
    }
  });

  it('forks independent, stable streams', () => {
    const root = new Rng(1);
    const traffic1 = root.fork('traffic').next();
    root.next(); // draws on the parent must not affect forks
    const traffic2 = new Rng(1).fork('traffic').next();
    expect(traffic1).toBe(traffic2);
    expect(root.fork('peds').next()).not.toBe(traffic1);
  });

  it('hashes strings stably (FNV-1a)', () => {
    expect(hashString('')).toBe(0x811c9dc5);
    expect(hashString('praha')).toBe(hashString('praha'));
  });
});
