import { describe, expect, it } from 'vitest';
import { HELI, HELI_S, heliAt, heliHour, HELIPAD, planesAt, runwayOf, type HeliPose, type Plane } from '../../src/core/aviation'; // prettier-ignore

const dayWith = (id: string): number => {
  for (let d = 20_000; ; d++) if (runwayOf(d) === id) return d;
};

describe('aircraft (M7 C8)', () => {
  it('runway shares over many days follow the published ones', () => {
    const n: Record<string, number> = {};
    for (let d = 0; d < 20_000; d++) n[runwayOf(d)] = (n[runwayOf(d)] ?? 0) + 1;
    expect(n['24']! / 20_000).toBeCloseTo(0.66, 1);
    expect(n['06']! / 20_000).toBeCloseTo(0.24, 1);
    expect(n['30']! / 20_000).toBeCloseTo(0.08, 1);
  });

  it('nobody flies low over the city: the lines pass 5 km or more from Old Town Square', () => {
    const out: Plane[] = [];
    for (const [id, near, far] of [
      ['24', 6500, 8000],
      ['06', 6500, 8000],
      ['30', 4500, 7000],
    ] as const) {
      // prettier-ignore
      const day = dayWith(id);
      let best = Infinity;
      let low = Infinity;
      for (let s = 0; s < 4000; s += 2)
        for (const p of planesAt(s, 12, day, out)) {
          const d = Math.hypot(p.x, p.z);
          if (d < best) [best, low] = [d, p.y];
        }
      expect(best, id).toBeGreaterThan(near);
      expect(best, id).toBeLessThan(far);
      expect(low, id).toBeGreaterThan(600);
    }
  });

  it('a flight moves on without a jump, and the side runways rest at night', () => {
    const day = dayWith('30');
    const was = new Map<number, Plane>();
    const out: Plane[] = [];
    for (let s = 0; s < 3000; s += 0.5) {
      for (const p of planesAt(s, 12, day, out)) {
        const q = was.get(p.id);
        if (q) expect(Math.hypot(p.x - q.x, p.z - q.z)).toBeLessThan(50);
        else if (s > 0) expect(p.up).toBeLessThan(0.05); // comes out of the haze
        was.set(p.id, { ...p });
      }
    }
    const north = (h: number): boolean => {
      for (let s = 0; s < 9000; s += 20) if (planesAt(s, h, day, out).some((p) => p.z < -2500)) return true;
      return false;
    };
    expect(north(12)).toBe(false);
    expect(north(23)).toBe(true);
  });

  it('the helicopter comes, stands on the lawn and leaves, without a jump', () => {
    const o: HeliPose = { x: 0, up: 0, z: 0, h: 0, pitch: 0, rotor: 0, on: 0 };
    let was: HeliPose | null = null;
    for (let t = 0; t < HELI_S; t += 0.1) {
      expect(heliAt(t, o)).toBe(true);
      expect(o.up).toBeGreaterThanOrEqual(0);
      if (was) {
        expect(Math.hypot(o.x - was.x, o.z - was.z)).toBeLessThan(12);
        expect(Math.abs(o.up - was.up)).toBeLessThan(1);
        expect(Math.abs(o.h - was.h)).toBeLessThan(0.06);
      }
      was = { ...o };
    }
    heliAt(HELI.in + 60, o);
    expect([o.x, o.z, o.up]).toEqual([HELIPAD.x, HELIPAD.z, 0]);
    expect(heliAt(HELI_S, o)).toBe(false);
    let n = 0;
    for (let d = 0; d < 3000; d++) if (heliHour(d) >= 0) n++;
    expect(n / 3000).toBeCloseTo(HELI.perDay, 1);
  });
});
