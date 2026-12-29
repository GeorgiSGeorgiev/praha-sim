import { describe, expect, it } from 'vitest';
import { hash } from '../../src/render/fx/crowd-util';
import { child, LAWN, LIVELY, mow, out } from '../../src/render/gardens/residents-plan';
import { THING } from '../../src/render/gardens/thing-kinds';

const fine = { day: 0.6, temp: 24, rain: 0, wind: 2 };
const share = (kind: number, sky: typeof fine, quarter = 40): number => {
  let n = 0;
  for (let i = 0; i < 2000; i++) if (out(kind, hash(i, 5), sky, quarter)) n++;
  return n / 2000;
};

describe('people in the gardens', () => {
  it('sit outside on a fine afternoon, some of them', () => {
    expect(share(THING.table, fine)).toBeGreaterThan(0.12);
    expect(share(THING.table, fine)).toBeLessThan(0.3);
    expect(child(THING.swing)).toBe(true);
  });

  it('are in when it rains, at night and in the cold', () => {
    for (const k of LIVELY) {
      expect(share(k, { ...fine, rain: 1 })).toBe(0);
      expect(share(k, { ...fine, day: -0.2 })).toBe(0);
      expect(share(k, { ...fine, day: 1.3 })).toBe(0);
      expect(share(k, { ...fine, temp: -3 })).toBe(0);
    }
  });

  it('stay for a while, and it is not always the same ones', () => {
    let same = 0;
    let later = 0;
    let n = 0;
    for (let i = 0; i < 2000; i++) {
      const s = hash(i, 5);
      if (!out(THING.table, s, fine, 40)) continue;
      n++;
      if (out(THING.table, s, fine, 41)) same++;
      if (out(THING.table, s, fine, 60)) later++;
    }
    expect(same / n).toBeGreaterThan(0.55);
    expect(later / n).toBeLessThan(0.4);
  });

  it('mow the whole square without a jump and never leave it', () => {
    const a = { x: 0, z: 0, h: 0, v: 0 };
    const r = 3;
    const rows = new Set<number>();
    let [px, pz] = [NaN, NaN];
    for (let t = 0; t < 400; t += 0.1) {
      mow(t, r, a);
      expect(Math.abs(a.x)).toBeLessThanOrEqual(r + 1e-6);
      expect(Math.abs(a.z)).toBeLessThanOrEqual(r + 1e-6);
      if (!Number.isNaN(px)) expect(Math.hypot(a.x - px, a.z - pz)).toBeLessThan(0.12);
      [px, pz] = [a.x, a.z];
      if (a.v > 0.5) rows.add(Math.round(a.z * 10));
    }
    expect(rows.size).toBeGreaterThanOrEqual(12);
    expect(LIVELY).toContain(LAWN);
  });
});
